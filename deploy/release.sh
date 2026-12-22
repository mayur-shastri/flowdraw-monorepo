#!/usr/bin/env bash
set -euo pipefail
umask 077

fail() { printf '%s\n' "$*" >&2; exit 1; }

action=${1:-}
service=${2:-}
order=${3:-}
candidate=${4:-}
commit=${5:-}
case "$action" in deploy|rollback) ;; *) fail 'Use deploy or rollback' ;; esac
case "$service" in web|api) ;; *) fail 'Select web or api' ;; esac
[[ "$order" =~ ^[1-9][0-9]{0,9}$ ]] || fail 'Expected the ancestor count of the main commit'
if [[ "$action" == deploy ]]; then
    [[ "$commit" =~ ^[0-9a-f]{40}$ ]] || fail 'Expected a full application Git SHA'
    [[ "${SCHEMA_REVISION:-}" =~ ^[0-9a-f]{40}$ ]] || fail 'Expected the migration tree revision'
fi

root=${FLOWDRAW_ROOT:-/opt/flowdraw}
project=${COMPOSE_PROJECT:-flowdraw}
smoke_origin=${SMOKE_ORIGIN:-http://127.0.0.1:8082}
smoke_host=${SMOKE_HOST:-flowdraw.mayurshastri.xyz}
owner=${REGISTRY_OWNER:?Set the monorepo GHCR owner}
owner=${owner,,}
tools=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
manifest="$root/release.env"
history="$root/release-history"
[[ "$root" = /* && "$project" =~ ^[a-z0-9][a-z0-9_-]*$ ]]
[[ "$owner" =~ ^[a-z0-9-]+$ && "$smoke_host" =~ ^[a-zA-Z0-9.-]+$ ]]
[[ "$smoke_origin" =~ ^http://127\.0\.0\.1:[0-9]+$ ]]
[[ -f "$root/.env" && -f "$root/compose.yml" && -f "$manifest" ]]
mkdir -p -- "$history"
exec 9>"$history/$project.lock"
flock -w 1800 9 || fail 'Timed out waiting for the production release lock'

read_manifest() {
    local -n entries=$1
    local key value
    while IFS='=' read -r key value || [[ -n "$key" ]]; do
        case "$key" in
            WEB_IMAGE|API_IMAGE|WEB_COMMIT|API_COMMIT|WEB_PREVIOUS_IMAGE|API_PREVIOUS_IMAGE|WEB_PREVIOUS_COMMIT|API_PREVIOUS_COMMIT|API_SCHEMA_REVISION) ;;
            ''|\#*) continue ;;
            *) fail 'Unknown release manifest key' ;;
        esac
        [[ ! -v entries[$key] ]] || fail "Duplicate release manifest key $key"
        entries[$key]=$value
    done < "$2"
}

declare -A state=() legacy=()
read_manifest state "$manifest"
digest='@sha256:[a-f0-9]{64}$'
legacy_manifest="$history/legacy.env"
if [[ -f "$legacy_manifest" ]]; then
    read_manifest legacy "$legacy_manifest"
else
    # The existing manifest was seeded with verified legacy digests before cutover.
    for app in WEB API; do
        case "$app" in WEB) package=frontend ;; API) package=backend ;; esac
        image=${state[${app}_IMAGE]:-}
        if [[ ! -v state[${app}_COMMIT] && "$image" =~ ^ghcr\.io/mayur-shastri/flowdraw-$package$digest ]]; then
            legacy[${app}_IMAGE]=$image
        fi
    done
fi
is_monorepo_image() { [[ "$2" =~ ^ghcr\.io/$owner/flowdraw-$1$digest ]]; }
is_allowed_image() {
    is_monorepo_image "$1" "$2" ||
        [[ "$2" =~ ^ghcr\.io/[a-z0-9-]+/[a-z0-9-]+$digest && "$2" == "${legacy[${1^^}_IMAGE]:-}" ]]
}

for app in web api; do
    is_allowed_image "$app" "${state[${app^^}_IMAGE]:-}" || fail "Invalid current image for $app"
    if [[ -v state[${app^^}_PREVIOUS_IMAGE] ]]; then
        is_allowed_image "$app" "${state[${app^^}_PREVIOUS_IMAGE]}" || fail "Invalid previous image for $app"
    fi
done

authority="$history/$project.collaboration-floor"
web_reservation="$history/$project.web.activation-reserved"
watermark="$history/$project.$service.order"
redis_retry="$history/$project.$service.redis-retry"
last_order=0
if [[ -f "$watermark" ]]; then read -r last_order < "$watermark"; fi
[[ "$last_order" =~ ^(0|[1-9][0-9]{0,9})$ ]] || fail 'Invalid release ordering state'
reserved_web=false
if [[ "$action" == deploy && "$service" == web && -f "$authority" && -f "$web_reservation" ]] &&
    [[ "$order" == "$last_order" && "$order" == "$(cat "$web_reservation")" ]]; then
    reserved_web=true
fi
retrying_redis=false
if [[ "$action" == deploy && "$service" == api && "$order" == "$last_order" && -f "$redis_retry" ]] &&
    [[ $(cat "$redis_retry") == "$order $commit $candidate" ]]; then
    retrying_redis=true
fi
if [[ "$action" == deploy && "$reserved_web" == false && "$retrying_redis" == false ]] && (( order <= last_order )); then
    printf 'Skipping stale or already attempted %s deployment at main position %s (recorded %s)\n' "$service" "$order" "$last_order"
    if (( order != last_order )) || [[ "${state[${service^^}_COMMIT]:-}" != "$commit" ||
        "${state[${service^^}_IMAGE]:-}" != "$candidate" ]]; then
        printf 'FLOWDRAW_DEPLOYMENT=skipped\n'
    fi
    exit 0
fi
if [[ "$action" == rollback ]] && (( order < last_order )); then
    fail "A newer $service release was attempted. Dispatch rollback again from current main."
fi
if [[ "$action" == deploy && "$service" == web && "${state[API_SCHEMA_REVISION]:-}" != "$SCHEMA_REVISION" ]]; then
    fail 'The API release for this database migration tree has not been verified. Retry after the API is ready.'
fi

export WEB_IMAGE=${state[WEB_IMAGE]} API_IMAGE=${state[API_IMAGE]}
export COMPOSE_IGNORE_ORPHANS=true COMPOSE_REMOVE_ORPHANS=false
base=(docker compose --project-name "$project" --project-directory "$root" --env-file "$root/.env" -f "$root/compose.yml")
compose=("${base[@]}" -f "$tools/compose.ghcr.yml")
configured=$("${base[@]}" config --services)
for required in web api db redis; do
    grep -Fxq "$required" <<< "$configured" || fail "Expected $required in Compose project $project"
done
if [[ "$service" == api ]]; then
    for required in db redis; do
        running=$("${base[@]}" ps -q "$required")
        [[ -n "$running" ]] || fail "Required service $required is not running in Compose project $project"
    done
fi

key=${service^^}
current=${state[${key}_IMAGE]}
if [[ "$action" == rollback && -z "$candidate" ]]; then
    # A missing, stopped, unhealthy, or unverified container needs the last verified image.
    candidate=$current
    container=$("${compose[@]}" ps -q "$service")
    if [[ -n "$container" ]] &&
        expected=$(docker image inspect --format '{{.Id}}' "$current" 2>/dev/null) &&
        [[ $(docker inspect --format '{{.Image}} {{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$container") =~ ^"$expected running "(healthy|none)$ ]]; then
        candidate=${state[${key}_PREVIOUS_IMAGE]:-}
        [[ -n "$candidate" ]] || fail "No previous verified image for $service. Supply an explicit digest."
    fi
fi
if [[ "$action" == deploy ]]; then
    is_monorepo_image "$service" "$candidate" || fail 'Expected a monorepo image digest'
else
    is_allowed_image "$service" "$candidate" || fail 'Expected a monorepo image digest or the exact preserved bootstrap digest'
fi

case "$service" in web) WEB_IMAGE=$candidate ;; api) API_IMAGE=$candidate ;; esac
"${compose[@]}" config --quiet
if [[ ! -f "$legacy_manifest" ]]; then
    next=$(mktemp "$history/.legacy.XXXXXX")
    trap 'rm -f -- "$next"' EXIT
    for app in WEB API; do
        if [[ -v legacy[${app}_IMAGE] ]]; then printf '%s_IMAGE=%s\n' "$app" "${legacy[${app}_IMAGE]}"; fi
    done > "$next"
    mv -- "$next" "$legacy_manifest"
fi
receipt=$(mktemp "$history/$project.$service.XXXXXX")
cp -- "$manifest" "$receipt"
printf 'Previous release manifest: %s\n' "$receipt"

# Fence older main commits before pulling or applying a candidate, even if the attempt fails.
# A rollback fences all pushes through the main revision from which it was dispatched.
next=$(mktemp "$history/.order.XXXXXX")
trap 'rm -f -- "$next"' EXIT
printf '%s\n' "$order" > "$next"
mv -- "$next" "$watermark"
rm -f -- "$redis_retry"
if [[ "$reserved_web" == true ]]; then rm -f -- "$web_reservation"; fi

report_failure() {
    local containers container
    printf '%s for %s\n' "$1" "$service"
    printf 'Last verified image: %s\nAttempted image: %s\nRollback receipt: %s\n' "$current" "$candidate" "$receipt"
    if containers=$("${compose[@]}" ps --all --quiet "$service" 2>/dev/null); then
        if [[ -z "$containers" ]]; then
            printf 'Actual container: missing\n'
        else
            while IFS= read -r container; do
                docker inspect --format 'Actual container: {{.Id}} status={{.State.Status}} health={{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}} exit={{.State.ExitCode}} image_id={{.Image}} image_ref={{.Config.Image}}' "$container" 2>/dev/null ||
                    printf 'Actual container: %s (status and image unavailable)\n' "$container"
            done <<< "$containers"
        fi
    else
        printf 'Actual container: status and image unavailable\n'
    fi
    local recovery_image=$current
    if [[ -f "$authority" && "$service" == api ]]; then
        if [[ $(docker image inspect --format '{{index .Config.Labels "io.flowdraw.collaboration"}}' "$current" 2>/dev/null || true) != 1 ]]; then
            recovery_image=$(sed -n 's/^initial_api=//p' "$authority")
        fi
    elif [[ -f "$authority" && "$service" == web && ${compatibility:-} == 1 ]]; then
        if [[ $(docker image inspect --format '{{index .Config.Labels "io.flowdraw.collaboration"}}' "$current" 2>/dev/null || true) != 1 ]]; then
            recovery_image=$candidate
        fi
    fi
    printf 'Manual rollback inputs: service=%s image=%s\n' "$service" "$recovery_image"
}

if ! "${compose[@]}" pull "$service"; then
    if [[ "$action" != rollback ]] || ! docker image inspect --format '{{.Id}}' "$candidate" >/dev/null 2>&1; then
        report_failure 'Image pull failed' >&2
        exit 1
    fi
    printf 'Using cached rollback digest %s\n' "$candidate"
fi
bootstrap=false
if [[ "$candidate" == "${legacy[${key}_IMAGE]:-}" ]]; then
    bootstrap=true
    commit=legacy
else
    revision=$(docker image inspect --format '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$candidate") ||
        { report_failure 'Image metadata unavailable' >&2; exit 1; }
    if [[ ! "$revision" =~ ^[0-9a-f]{40}$ || ( "$action" == deploy && "$revision" != "$commit" ) ]]; then
        report_failure 'Image Git revision verification failed' >&2
        exit 1
    fi
    commit=$revision
fi
compatibility=$(docker image inspect --format '{{index .Config.Labels "io.flowdraw.collaboration"}}' "$candidate") ||
    fail 'Cannot verify collaboration capability on candidate image'
if [[ -f "$authority" && "$compatibility" != 1 ]]; then
    printf 'Rejected incompatible %s image. Active collaboration floor and first compatible API digest:\n' "$service" >&2
    cat "$authority" >&2
    fail 'Retry with a compatible historical digest. For first-release recovery, see the activation runbook.'
fi
if [[ "$service" == web && "$compatibility" == 1 && ! -f "$authority" ]]; then
    fail 'The authoritative API must activate before the collaboration web image.'
fi
fail_redis_preflight() {
    if [[ "$action" == deploy ]]; then
        # No migrations or container replacements have run. Only this exact release may retry.
        next=$(mktemp "$history/.redis-retry.XXXXXX")
        printf '%s %s %s\n' "$order" "$commit" "$candidate" > "$next"
        mv -- "$next" "$redis_retry"
    fi
    printf 'FLOWDRAW_PREFLIGHT=redis\n'
    fail "$1"
}

if [[ "$service" == api && "$compatibility" == 1 ]]; then
    redis_container=$("${base[@]}" ps -q redis)
    [[ -n "$redis_container" ]] || fail_redis_preflight 'Authoritative Redis is not running'
    for setting in appendonly:yes appendfsync:everysec maxmemory-policy:noeviction; do
        name=${setting%:*}
        actual=$(docker exec "$redis_container" redis-cli --raw CONFIG GET "$name") ||
            fail_redis_preflight 'Cannot verify authoritative Redis settings'
        [[ "$actual" == "$(printf '%s\n%s' "$name" "${setting#*:}")" ]] || fail_redis_preflight "Authoritative Redis requires $setting"
    done
    [[ $(docker inspect --format '{{range .Mounts}}{{if eq .Destination "/data"}}{{.Name}}{{end}}{{end}}'         "$redis_container") == "${project}_redisdata" ]] ||
        fail_redis_preflight 'Authoritative Redis requires the named persistent /data volume'
fi

if [[ "$action" == deploy && "$service" == api ]]; then
    backup_dir="$root/database-backups"
    if [[ ! -d "$backup_dir" || -L "$backup_dir" ]] ||
        [[ $(stat -c '%a' -- "$backup_dir") != 700 ]]; then
        printf 'FLOWDRAW_MIGRATIONS=failed\n'
        fail 'Configure the private VPS database-backups directory (mode 0700) before deploying the API.'
    fi
    if ! "${compose[@]}" run --rm --no-deps --pull never -T \
        --volume "$backup_dir:/migration-backups" --entrypoint node api deploy-migrations.cjs; then
        printf 'FLOWDRAW_MIGRATIONS=failed\n'
        report_failure 'Database migration step failed before container replacement' >&2
        exit 1
    fi
fi

# Persist the compatibility floor before the first API that can accept live writes starts.
# This is deliberately fail closed if first startup fails.
if [[ "$service" == api && "$compatibility" == 1 && ! -f "$authority" ]]; then
    # Also fence jobs running older web release scripts during the API-first window.
    web_order_file="$history/$project.web.order"
    prior_web=0
    if [[ -f "$web_order_file" ]]; then read -r prior_web < "$web_order_file"; fi
    [[ "$prior_web" =~ ^(0|[1-9][0-9]{0,9})$ ]] || fail 'Invalid web release ordering state'
    if (( order > prior_web )); then
        next=$(mktemp "$history/.web-order.XXXXXX")
        printf '%s\n' "$order" > "$next"
        mv -- "$next" "$web_reservation"
        next=$(mktemp "$history/.web-order.XXXXXX")
        printf '%s\n' "$order" > "$next"
        mv -- "$next" "$web_order_file"
    fi
    next=$(mktemp "$history/.authority.XXXXXX")
    printf 'protocol=1\ninitial_api=%s\nactivation_order=%s\ninitial_schema=%s\n' "$candidate" "$order" "$SCHEMA_REVISION" > "$next"
    mv -- "$next" "$authority"
fi

"${compose[@]}" up -d --no-deps --no-build --pull never --force-recreate "$service" || {
    status=$?
    report_failure 'Candidate startup failed' >&2
    exit "$status"
}

smoke() {
    local container expected body
    container=$("${compose[@]}" ps -q "$service") || return
    [[ -n "$container" ]] || return
    expected=$(docker image inspect --format '{{.Id}}' "$candidate") || return
    [[ $(docker inspect --format '{{.Image}}' "$container") == "$expected" ]] || return
    if [[ "$service" == web ]]; then
        body=$(curl -fsS --max-time 5 -H "Host: $smoke_host" "$smoke_origin/auth/callback") || return
        grep -qi '<!doctype html>' <<< "$body" || return
        if [[ "$bootstrap" == false ]]; then
            [[ $(curl -sS --max-time 5 -H "Host: $smoke_host" -o /dev/null -w '%{http_code}' -X POST "$smoke_origin/mcp/diagram/generate") == 410 ]]
        fi
    elif [[ "$bootstrap" == true ]]; then
        docker exec "$container" wget -q -T 5 -O /dev/null http://127.0.0.1:5000/
    else
        docker exec "$container" wget -q -T 5 -O /dev/null http://127.0.0.1:5000/health/ready
    fi
}

verified=false
for _ in {1..30}; do
    if smoke; then verified=true; break; fi
    sleep 2
done
if [[ "$verified" != true ]]; then
    report_failure 'Readiness verification failed' >&2
    exit 1
fi

if [[ "$candidate" != "$current" ]]; then
    state[${key}_PREVIOUS_IMAGE]=$current
    state[${key}_PREVIOUS_COMMIT]=${state[${key}_COMMIT]:-legacy}
fi
state[${key}_IMAGE]=$candidate
state[${key}_COMMIT]=$commit
if [[ "$service" == api ]]; then
    if [[ "$action" == deploy ]]; then
        state[API_SCHEMA_REVISION]=$SCHEMA_REVISION
    elif [[ -f "$authority" && "$candidate" == "$(sed -n 's/^initial_api=//p' "$authority")" ]] &&
        [[ $(docker image inspect --format '{{index .Config.Labels "io.flowdraw.collaboration"}}' "$current" 2>/dev/null || true) != 1 ]]; then
        first_schema=$(sed -n 's/^initial_schema=//p' "$authority")
        [[ "$first_schema" =~ ^[0-9a-f]{40}$ ]] || fail 'Invalid first activation migration tree'
        state[API_SCHEMA_REVISION]=$first_schema
    fi
fi
next=$(mktemp "$root/.release.XXXXXX")
for field in WEB API; do
    for suffix in IMAGE COMMIT PREVIOUS_IMAGE PREVIOUS_COMMIT; do
        entry=${field}_${suffix}
        if [[ -v state[$entry] ]]; then printf '%s=%s\n' "$entry" "${state[$entry]}"; fi
    done
    if [[ "$field" == API && -v state[API_SCHEMA_REVISION] ]]; then
        printf 'API_SCHEMA_REVISION=%s\n' "${state[API_SCHEMA_REVISION]}"
    fi
done > "$next"
mv -- "$next" "$manifest"
printf '%s verified for %s: %s (commit %s). Previous manifest: %s\n' "$action" "$service" "$candidate" "$commit" "$receipt"

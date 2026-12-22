#!/usr/bin/env bash
set -euo pipefail

tools=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
root=$(mktemp -d)
mkdir "$root/bin" "$root/release-history" "$root/ssh-temp"
mkdir -m 700 "$root/database-backups"
cleanup() {
    if [[ -n "${first:-}" ]]; then
        touch "$root/resume.signal" "$root/done.signal"
        wait "$first" || true
        if [[ -n "${second:-}" ]]; then wait "$second" || true; fi
    fi
    rm -f -- "$root/bin/"* "$root/release-history/"* "$root/"*.env "$root/.env" "$root/compose.yml" \
        "$root/"*.container "$root/"*.log "$root/"*.signal "$root/"*.sh
    rmdir -- "$root/bin" "$root/release-history" "$root/ssh-temp" "$root/database-backups" "$root"
}
trap cleanup EXIT
touch "$root/.env" "$root/compose.yml"
export FLOWDRAW_ROOT=$root REGISTRY_OWNER=test-owner
export SCHEMA_REVISION=1234567890123456789012345678901234567890
export MOCK_REAL_SLEEP=$(command -v sleep)

# Run real flock on Linux CI. On Git Bash, model the held lock for the blocking regression.
if ! command -v flock >/dev/null; then
    cat > "$root/bin/flock" <<'MOCK'
#!/usr/bin/env bash
set -eu
[[ "$*" == '-w 1800 9' ]]
if [[ "${MOCK_WAIT:-}" == yes ]]; then
    while [[ ! -f "$FLOWDRAW_ROOT/done.signal" ]]; do "$MOCK_REAL_SLEEP" 0.05; done
fi
MOCK
fi
printf '#!/usr/bin/env bash\nexit 0\n' > "$root/bin/sleep"
cat > "$root/bin/docker" <<'MOCK'
#!/usr/bin/env bash
set -eu
root=$FLOWDRAW_ROOT
if [[ "$1" == compose ]]; then
    case " $* " in
        *' config --services '*) printf '%s\n' web api db redis ;;
        *' config --quiet '*) ;;
        *' ps -q '*|*' ps --all --quiet '*)
            app=${!#}
            case "$app" in
                db|redis) [[ "${MOCK_STOPPED_DEP:-}" == "$app" ]] || printf '%s\n' "$app" ;;
                *)
                    if [[ -f "$root/$app.container" ]]; then
                        read -r image status < "$root/$app.container"
                        if [[ "$*" == *' ps --all --quiet '* || "$status" == running || "$status" == unhealthy ]]; then
                            printf '%s\n' "$app"
                        fi
                    fi
                    ;;
            esac
            ;;
        *' pull '*)
            printf 'pull %s\n' "${!#}" >> "$root/operations.log"
            [[ "${MOCK_PULL_FAIL:-}" != yes ]]
            ;;
        *' run --rm --no-deps --pull never -T '*)
            [[ "$*" == *" $root/database-backups:/migration-backups --entrypoint node api deploy-migrations.cjs" ]]
            printf 'migrate %s\n' "$API_IMAGE" >> "$root/operations.log"
            if [[ "${MOCK_BLOCK:-}" == yes ]]; then
                touch "$root/entered.signal"
                while [[ ! -f "$root/resume.signal" ]]; do "$MOCK_REAL_SLEEP" 0.05; done
            fi
            if [[ "${MOCK_MIGRATION:-}" == fail ]]; then
                printf 'FLOWDRAW_MIGRATIONS=failed\n'
                exit 1
            fi
            printf 'FLOWDRAW_MIGRATIONS=%s\n' "${MOCK_MIGRATION:-up_to_date}"
            ;;
        *' up -d --no-deps --no-build --pull never --force-recreate '*)
            app=${!#}
            key=${app^^}_IMAGE
            printf 'up %s %s\n' "$app" "${!key}" >> "$root/operations.log"
            case "${MOCK_START:-}" in
                fail)
                    printf '%s exited\n' "${!key}" > "$root/$app.container"
                    exit 17
                    ;;
                unhealthy) printf '%s unhealthy\n' "${!key}" > "$root/$app.container" ;;
                *) printf '%s running\n' "${!key}" > "$root/$app.container" ;;
            esac
            ;;
        *) exit 8 ;;
    esac
elif [[ "$1 $2" == 'image inspect' ]]; then
    image=${!#}
    case "$4" in
        *io.flowdraw.collaboration*)
            case " ${MOCK_COMPATIBLE:-} " in *" $image "*) printf '1\n' ;; *) printf '\n' ;; esac
            ;;
        *org.opencontainers.image.revision*)
            sha=${image##*:}
            printf '%s\n' "${sha:0:40}"
            ;;
        *) printf '%s\n' "$image" ;;
    esac
elif [[ "$1 $2" == 'volume inspect' ]]; then
    printf 'flowdraw_redisdata
'
elif [[ "$1" == exec && "$2" == redis ]]; then
    [[ "${MOCK_REDIS_BAD:-}" != yes ]]
    case "${!#}" in
        persistence) printf '%s
' loading:0 aof_enabled:1 aof_rewrite_in_progress:0 aof_rewrite_scheduled:0 aof_last_bgrewrite_status:ok aof_last_write_status:ok ;;
        appendonly) printf 'appendonly\nyes\n' ;;
        appendfsync) printf 'appendfsync\neverysec\n' ;;
        maxmemory-policy) printf 'maxmemory-policy\nnoeviction\n' ;;
        *) exit 22 ;;
    esac
elif [[ "$1" == inspect && "${!#}" == redis ]]; then
    case "$3" in
        *State.Running*) printf 'true
' ;;
        *Config.Cmd*) printf 'redis-server --appendonly yes --appendfsync everysec --maxmemory-policy noeviction
' ;;
        *) printf 'flowdraw_redisdata
' ;;
    esac
elif [[ "$1" == inspect ]]; then
    app=${!#}
    read -r image status < "$root/$app.container"
    case "$3" in
        'Actual container:'*) printf 'Actual container: %s status=%s image_id=%s\n' "$app" "$status" "$image" ;;
        '{{.Image}}') printf '%s\n' "$image" ;;
        *)
            if [[ "$status" == unhealthy ]]; then printf '%s running unhealthy\n' "$image"
            else printf '%s %s none\n' "$image" "$status"; fi
            ;;
    esac
elif [[ "$1" == exec && "$*" == *127.0.0.1:5000* ]]; then
    read -r image status < "$root/api.container"
    printf 'probe %s\n' "${!#}" >> "$root/probes.log"
    [[ "$status" == running ]]
else
    exit 9
fi
MOCK
cat > "$root/bin/curl" <<'MOCK'
#!/usr/bin/env bash
case "${!#}" in
    */auth/callback) printf '<!doctype html>' ;;
    */mcp/diagram/generate) printf '410' ;;
    *) exit 9 ;;
esac
MOCK
chmod +x "$root/bin/"*
export PATH="$root/bin:$PATH"
bash "$tools/ssh-release.sh" deploy > "$root/deploy.sh"
bash "$tools/ssh-release.sh" deploy --capture-result > "$root/capture.sh"
bash "$tools/ssh-release.sh" rollback > "$root/rollback.sh"

digest() { printf '%64s' '' | tr ' ' "$1"; }
web() { printf 'ghcr.io/test-owner/flowdraw-web@sha256:%s' "$(digest "$1")"; }
api() { printf 'ghcr.io/test-owner/flowdraw-api@sha256:%s' "$(digest "$1")"; }
revision() { printf '%.40s' "$(digest "$1")"; }
release() {
    SERVICE="$2" MAIN_POSITION="$3" IMAGE="${4:-}" APP_COMMIT="${5:-}" \
        TMPDIR="$root/ssh-temp" bash "$root/$1.sh"
}
deploy() { release deploy "$1" "$2" "$("$1" "$3")" "$(revision "$3")"; }
assert_manifest() { grep -Fxq "$1" "$root/release.env"; }
assert_api() { grep -Fxq "$1 running" "$root/api.container"; }
assert_web() { grep -Fxq "$1 running" "$root/web.container"; }

legacy_web="ghcr.io/mayur-shastri/flowdraw-frontend@sha256:$(digest a)"
legacy_api="ghcr.io/mayur-shastri/flowdraw-backend@sha256:$(digest b)"
printf 'WEB_IMAGE=%s\nAPI_IMAGE=%s\n' "$legacy_web" "$legacy_api" > "$root/release.env"
printf '%s running\n' "$legacy_web" > "$root/web.container"
printf '%s running\n' "$legacy_api" > "$root/api.container"

# A web workflow from a separate push cannot overtake a pending schema.
if deploy web 9 1 > "$root/schema.log" 2>&1; then exit 1; fi
grep -Fq 'database migration tree has not been verified' "$root/schema.log"
assert_web "$legacy_web"
printf 'API_SCHEMA_REVISION=%s\n' "$SCHEMA_REVISION" >> "$root/release.env"
# Independent automatic deployment and first-cutover rollback.
deploy web 10 1
grep -Fxq "WEB_IMAGE=$legacy_web" "$root/release-history/legacy.env"
grep -Fxq "API_IMAGE=$legacy_api" "$root/release-history/legacy.env"
assert_manifest "WEB_COMMIT=$(revision 1)"
assert_manifest "WEB_PREVIOUS_IMAGE=$legacy_web"
assert_api "$legacy_api"
release rollback web 10
assert_web "$legacy_web"
deploy web 11 2
deploy api 12 3
assert_manifest "API_IMAGE=$(api 3)"
assert_manifest "API_COMMIT=$(revision 3)"
assert_web "$(web 2)"
grep -Fxq "migrate $(api 3)" "$root/operations.log"

# A migration failure preserves the verified manifest and running containers.
cp "$root/release.env" "$root/before.env"
if MOCK_MIGRATION=fail deploy api 13 5 > "$root/migration.log" 2>&1; then exit 1; fi
grep -Fq 'Database migration step failed before container replacement' "$root/migration.log"
grep -Fxq 'FLOWDRAW_MIGRATIONS=failed' "$root/migration.log"
assert_api "$(api 3)"
assert_web "$(web 2)"
cmp "$root/before.env" "$root/release.env"
if grep -Fxq "up api $(api 5)" "$root/operations.log"; then exit 1; fi
# GitHub can capture the real release and migration outcomes after SSH returns.
MOCK_MIGRATION=fail release capture api 30 "$(api a)" "$(revision a)" > "$root/capture.log"
grep -Fxq 'FLOWDRAW_RELEASE=failed' "$root/capture.log"
grep -Fxq 'FLOWDRAW_MIGRATIONS=failed' "$root/capture.log"
rm -f -- "$root/release-history/flowdraw.api.order"

# Report readiness failure, preserve the manifest, and never auto-reapply the previous digest.
cp "$root/release.env" "$root/before.env"
if MOCK_START=unhealthy deploy api 14 4 > "$root/failure.log" 2>&1; then exit 1; fi
grep -Fq 'Readiness verification failed for api' "$root/failure.log"
grep -Fq "Last verified image: $(api 3)" "$root/failure.log"
grep -Fq "Attempted image: $(api 4)" "$root/failure.log"
grep -Fq "status=unhealthy image_id=$(api 4)" "$root/failure.log"
grep -Fq "Manual rollback inputs: service=api image=$(api 3)" "$root/failure.log"
receipt=$(sed -n 's/^Rollback receipt: //p' "$root/failure.log")
cmp "$root/before.env" "$receipt"
cmp "$root/before.env" "$root/release.env"
grep -Fxq "$(api 4) unhealthy" "$root/api.container"
deploy api 13 5
deploy api 14 4
grep -Fxq "$(api 4) unhealthy" "$root/api.container"
release rollback api 15
assert_api "$(api 3)"
cmp "$root/before.env" "$root/release.env"

# After a verified release, the default is its predecessor. Historical overrides read OCI metadata.
deploy api 16 6
release rollback api 17
assert_api "$(api 3)"
assert_manifest "API_PREVIOUS_IMAGE=$(api 6)"
MOCK_PULL_FAIL=yes release rollback api 17 "$(api 6)"
assert_api "$(api 6)"
assert_manifest "API_COMMIT=$(revision 6)"
if release rollback api 17 "ghcr.io/mayur-shastri/flowdraw-backend@sha256:$(digest c)"; then exit 1; fi

# Crash and missing-container recovery both restore the last verified digest.
cp "$root/release.env" "$root/before.env"
status=0
MOCK_START=fail deploy api 18 7 > "$root/failure.log" 2>&1 || status=$?
[[ "$status" == 17 ]]
grep -Fq 'Candidate startup failed for api' "$root/failure.log"
cmp "$root/before.env" "$root/release.env"
release rollback api 18
assert_api "$(api 6)"
rm -f -- "$root/api.container"
release rollback api 19
assert_api "$(api 6)"
if MOCK_STOPPED_DEP=db release rollback api 19 "$legacy_api"; then exit 1; fi
assert_api "$(api 6)"
release rollback api 19 "$legacy_api"
assert_api "$legacy_api"
grep -Fxq 'probe http://127.0.0.1:5000/' "$root/probes.log"
assert_web "$(web 2)"
if release deploy mcp 20 "$(api 7)" "$(revision 7)"; then exit 1; fi

# Hold a deploy inside migration while a manual rollback waits for the same VPS lock.
# After release, rollback selects the predecessor from the newly verified manifest.
(MOCK_BLOCK=yes deploy api 21 8 > "$root/first.log" 2>&1; touch "$root/done.signal") &
first=$!
for _ in {1..100}; do
    [[ ! -f "$root/entered.signal" ]] || break
    "$MOCK_REAL_SLEEP" 0.05
done
[[ -f "$root/entered.signal" ]]
(MOCK_WAIT=yes release rollback api 22 > "$root/second.log" 2>&1) &
second=$!
"$MOCK_REAL_SLEEP" 0.25
kill -0 "$second"
assert_api "$legacy_api"
if grep -Fxq "up api $(api 8)" "$root/operations.log"; then exit 1; fi
touch "$root/resume.signal"
wait "$first"
wait "$second"
assert_api "$legacy_api"
deploy api 22 9
assert_api "$legacy_api"
assert_manifest "API_PREVIOUS_IMAGE=$(api 8)"
assert_manifest "WEB_IMAGE=$(web 2)"
# No rollback or web deployment used the migration command.
if grep -Fxq "migrate $legacy_api" "$root/operations.log" ||
    grep -Eq '^migrate .*flowdraw-web' "$root/operations.log"; then exit 1; fi
# All remote invocations, including failed releases, must clean up their temporary payloads.
if [[ -n $(ls -A "$root/ssh-temp") ]]; then exit 1; fi
printf 'Release regression tests passed\n'

# First activation fences incompatible rollback even if startup failed.
order=900
export MOCK_COMPATIBLE="$(api e) $(web e) $(api f)"
if MOCK_REDIS_BAD=yes deploy api "$order" e > "$root/redis-policy.log" 2>&1; then exit 1; fi
grep -Fq 'Redis configuration or data migration failed' "$root/redis-policy.log"
grep -Fxq 'FLOWDRAW_PREFLIGHT=redis' "$root/redis-policy.log"
deploy api "$((order - 1))" e > "$root/stale-preflight.log"
grep -Fxq 'FLOWDRAW_DEPLOYMENT=skipped' "$root/stale-preflight.log"
deploy api "$order" f > "$root/different-preflight.log"
grep -Fxq 'FLOWDRAW_DEPLOYMENT=skipped' "$root/different-preflight.log"
[[ ! -f "$root/release-history/flowdraw.collaboration-floor" ]]
if MOCK_START=fail deploy api "$order" e > "$root/activation.log" 2>&1; then exit 1; fi
grep -Fxq "initial_api=$(api e)" "$root/release-history/flowdraw.collaboration-floor"
[[ $(cat "$root/release-history/flowdraw.web.order") == "$order" ]]
[[ ! -f "$root/release-history/flowdraw.api.redis-retry" ]]
deploy api "$order" e > "$root/attempted-startup.log"
grep -Fxq 'FLOWDRAW_DEPLOYMENT=skipped' "$root/attempted-startup.log"
if release rollback api "$((order + 2))" "$(api a)" > "$root/incompatible.log" 2>&1; then exit 1; fi
grep -Fq 'Rejected incompatible api image' "$root/incompatible.log"
release rollback api "$((order + 2))" "$(api e)"
assert_api "$(api e)"
deploy api "$((order + 3))" f
release rollback api "$((order + 4))"
assert_api "$(api e)"
deploy web "$order" e
[[ ! -f "$root/release-history/flowdraw.web.activation-reserved" ]]
if release rollback web "$((order + 6))" "$legacy_web" > "$root/incompatible-web.log" 2>&1; then exit 1; fi
grep -Fq 'Rejected incompatible web image' "$root/incompatible-web.log"

#!/usr/bin/env bash
set -euo pipefail
umask 077

action=${1:?Use promote or rollback}
service=${2:?Select web, api, or mcp}
candidate=${3:?Supply an image digest or absent for MCP rollback}
case "$action" in promote|rollback) ;; *) exit 2 ;; esac
case "$service" in web|api|mcp) ;; *) exit 2 ;; esac

root=${FLOWDRAW_ROOT:-/opt/flowdraw}
project=${COMPOSE_PROJECT:-flowdraw}
smoke_origin=${SMOKE_ORIGIN:-http://127.0.0.1:8082}
smoke_host=${SMOKE_HOST:-flowdraw.mayurshastri.xyz}
owner=${REGISTRY_OWNER:?Set the monorepo GHCR owner}
owner=${owner,,}
bundle=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
manifest="$root/release.env"
[[ "$root" = /* && "$project" =~ ^[a-z0-9][a-z0-9_-]*$ ]]
[[ "$owner" =~ ^[a-z0-9-]+$ && "$smoke_host" =~ ^[a-zA-Z0-9.-]+$ ]]
[[ "$smoke_origin" =~ ^http://127\.0\.0\.1:[0-9]+$ ]]
[[ -f "$root/.env" && -f "$root/compose.yml" && -f "$manifest" ]]

is_app_image() {
    local app=$1 image=$2 allow_legacy=$3 legacy
    case "$app" in web) legacy=frontend ;; api) legacy=backend ;; mcp) legacy= ;; esac
    local digest='@sha256:[a-f0-9]{64}$'
    [[ "$image" =~ ^ghcr\.io/$owner/flowdraw-$app$digest ]] ||
        [[ "$allow_legacy" == true && -n "$legacy" && "$image" =~ ^ghcr\.io/mayur-shastri/flowdraw-$legacy$digest ]]
}

if [[ "$candidate" == absent ]]; then
    [[ "$action" == rollback && "$service" == mcp ]]
elif [[ "$action" == rollback ]]; then
    is_app_image "$service" "$candidate" true
else
    is_app_image "$service" "$candidate" false
fi

history="$root/release-history"
mkdir -p -- "$history"
exec 9>"$history/$project.lock"
flock -n 9

# Parse only the three image keys. The release manifest is data, not shell code.
WEB_IMAGE= API_IMAGE= MCP_IMAGE=
declare -A seen=()
while IFS='=' read -r key value || [[ -n "$key" ]]; do
    case "$key" in
        WEB_IMAGE|API_IMAGE|MCP_IMAGE) ;;
        ''|\#*) continue ;;
        *) printf 'Unknown key in release manifest\n' >&2; exit 2 ;;
    esac
    [[ ! -v seen[$key] ]]
    seen[$key]=1
    printf -v "$key" '%s' "$value"
done < "$manifest"
is_app_image web "$WEB_IMAGE" true
is_app_image api "$API_IMAGE" true
if [[ -n "$MCP_IMAGE" ]]; then is_app_image mcp "$MCP_IMAGE" false; fi

export WEB_IMAGE API_IMAGE MCP_IMAGE
export COMPOSE_IGNORE_ORPHANS=true COMPOSE_REMOVE_ORPHANS=false
compose=(docker compose --project-name "$project" --project-directory "$root" --env-file "$root/.env"
    -f "$root/compose.yml" -f "$bundle/compose.ghcr.yml")
if [[ "$service" == mcp ]]; then compose+=(-f "$bundle/compose.mcp.yml"); fi

# Confirm the live project exists without using the edge stack as a Compose input.
base=(docker compose --project-name "$project" --project-directory "$root" --env-file "$root/.env" -f "$root/compose.yml")
for required in web api db redis; do
    [[ -n $("${base[@]}" ps -q "$required") ]]
done
receipt=$(mktemp "$history/$project.$service.XXXXXX")
cp -- "$manifest" "$receipt"
printf 'Previous release manifest: %s\n' "$receipt"

if [[ "$candidate" == absent ]]; then
    container=$(docker ps -q --filter "label=com.docker.compose.project=$project" --filter "label=com.docker.compose.service=mcp")
    if [[ -n "$container" ]]; then
        [[ "$container" =~ ^[a-f0-9]+$ ]]
        docker stop "$container"
    fi
    MCP_IMAGE=
else
    case "$service" in web) WEB_IMAGE=$candidate ;; api) API_IMAGE=$candidate ;; mcp) MCP_IMAGE=$candidate ;; esac
    "${compose[@]}" config --quiet
    "${compose[@]}" pull "$service"
    "${compose[@]}" up -d --no-deps --no-build --pull never "$service"

    smoke() {
        local container body
        container=$("${compose[@]}" ps -q "$service") || return
        [[ -n "$container" ]] || return
        [[ $(docker inspect --format '{{.Image}}' "$container") == "$(docker image inspect --format '{{.Id}}' "$candidate")" ]] || return
        case "$service" in
            web)
                body=$(curl -fsS --max-time 5 -H "Host: $smoke_host" "$smoke_origin/auth/callback") || return
                grep -qi '<!doctype html>' <<< "$body" || return
                if [[ "$candidate" != ghcr.io/mayur-shastri/flowdraw-frontend@* ]]; then
                    [[ $(curl -sS --max-time 5 -H "Host: $smoke_host" -o /dev/null -w '%{http_code}' -X POST "$smoke_origin/mcp/diagram/generate") == 410 ]] || return
                fi
                ;;
            api)
                if [[ "$candidate" == ghcr.io/mayur-shastri/flowdraw-backend@* ]]; then
                    docker exec "$container" wget -q -T 5 -O /dev/null http://127.0.0.1:5000/ || return
                else
                    docker exec "$container" wget -q -T 5 -O /dev/null http://127.0.0.1:5000/health/ready || return
                fi
                ;;
            mcp)
                docker exec "$container" node -e 'fetch("http://127.0.0.1:5001/diagram/generate",{method:"POST",signal:AbortSignal.timeout(5000)}).then(r=>{if(r.status!==410)throw Error("Expected 410");})'
                return
                ;;
        esac
        [[ $(curl -sS --max-time 5 -H "Host: $smoke_host" -o /dev/null -w '%{http_code}' "$smoke_origin/diagrams/get-diagrams") == 401 ]]
    }

    verified=false
    for _ in {1..30}; do
        if smoke; then verified=true; break; fi
        sleep 2
    done
    if [[ "$verified" != true ]]; then
        printf 'Verification failed. Previous manifest: %s\n' "$receipt" >&2
        exit 1
    fi
fi

next=$(mktemp "$root/.release.XXXXXX")
trap 'rm -f -- "$next"' EXIT
printf 'WEB_IMAGE=%s\nAPI_IMAGE=%s\n' "$WEB_IMAGE" "$API_IMAGE" > "$next"
if [[ -n "$MCP_IMAGE" ]]; then printf 'MCP_IMAGE=%s\n' "$MCP_IMAGE" >> "$next"; fi
mv -- "$next" "$manifest"
printf '%s verified for %s. Previous manifest: %s\n' "$action" "$service" "$receipt"

#!/usr/bin/env bash
set -euo pipefail
umask 077

: "${COMPOSE_PROJECT:?Set the inventoried production project}"
: "${FLOWDRAW_ENV_FILE:?Set the absolute path to the existing runtime env file}"
: "${SMOKE_ORIGIN:?Set the loopback web origin}"
: "${SMOKE_HOST:?Set the web Caddy host}"
: "${REGISTRY_OWNER:?Set the GHCR owner}"
[[ "$COMPOSE_PROJECT" =~ ^[a-z0-9][a-z0-9_-]*$ ]]
[[ "$FLOWDRAW_ENV_FILE" = /* && -f "$FLOWDRAW_ENV_FILE" ]]
[[ "$SMOKE_ORIGIN" =~ ^http://127\.0\.0\.1:[0-9]+$ ]]
[[ "$SMOKE_HOST" =~ ^[A-Za-z0-9.-]+$ ]]

owner=${REGISTRY_OWNER,,}
digest_pattern='@sha256:[0-9a-f]{64}$'
[[ "${WEB_IMAGE:-}" =~ ^ghcr\.io/$owner/flowdraw-frontend$digest_pattern ]]
[[ "${API_IMAGE:-}" =~ ^ghcr\.io/$owner/flowdraw-backend$digest_pattern ]]
[[ "${MCP_IMAGE:-}" =~ ^ghcr\.io/$owner/flowdraw-mcp$digest_pattern ]]
export WEB_IMAGE API_IMAGE MCP_IMAGE

# Use a host-wide lock scoped to the existing runtime configuration directory.
state_dir=$(dirname "$FLOWDRAW_ENV_FILE")/release-history
mkdir -p "$state_dir"
exec 9>"$state_dir/$COMPOSE_PROJECT.lock"
flock -n 9
compose=(docker compose --project-name "$COMPOSE_PROJECT" --env-file "$FLOWDRAW_ENV_FILE"
    -f deploy/compose.yml -f deploy/compose.ghcr.yml)
"${compose[@]}" config --quiet

receipt=$(mktemp "$state_dir/$COMPOSE_PROJECT.XXXXXX")
for service in web api mcp db redis; do
    container=$("${compose[@]}" ps -q "$service")
    if [[ -z "$container" ]]; then
        if [[ "$service" == mcp ]]; then
            printf '%s absent\n' "$service" >> "$receipt"
            continue
        fi
        printf 'Existing %s service is missing from the selected project\n' "$service" >&2
        exit 1
    fi
    if [[ "$service" == db || "$service" == redis ]]; then continue; fi
    image_id=$(docker inspect --format '{{.Image}}' "$container")
    rollback_tag="flowdraw-rollback-$service:${receipt##*.}"
    docker image tag "$image_id" "$rollback_tag"
    printf '%s %s %s\n' "$service" "$image_id" "$rollback_tag" >> "$receipt"
done

"${compose[@]}" pull web api mcp
"${compose[@]}" up -d --no-deps --no-build --pull never web api mcp

for service in web api mcp; do
    case "$service" in
        web) image=$WEB_IMAGE ;;
        api) image=$API_IMAGE ;;
        mcp) image=$MCP_IMAGE ;;
    esac
    container=$("${compose[@]}" ps -q "$service")
    [[ $(docker inspect --format '{{.Image}}' "$container") == $(docker image inspect --format '{{.Id}}' "$image") ]]
done

smoke() {
    local headers=(-H "Host: $SMOKE_HOST")
    curl -fsS --max-time 5 "${headers[@]}" "$SMOKE_ORIGIN/health/ready" | grep -Fq '"status":"ok"' &&
        curl -fsS --max-time 5 "${headers[@]}" "$SMOKE_ORIGIN/auth/callback" | grep -qi '<!doctype html>' &&
        [[ $(curl -sS --max-time 5 "${headers[@]}" -o /dev/null -w '%{http_code}' "$SMOKE_ORIGIN/diagrams/get-diagrams") == 401 ]] &&
        [[ $(curl -sS --max-time 5 "${headers[@]}" -o /dev/null -w '%{http_code}' -X POST "$SMOKE_ORIGIN/mcp/diagram/generate") == 410 ]]
}
for _ in {1..30}; do
    if smoke; then
        printf 'Release verified. Previous image receipt: %s\n' "$receipt"
        exit 0
    fi
    sleep 2
done
printf 'Readiness failed. Use the rehearsed rollback with receipt %s\n' "$receipt" >&2
exit 1

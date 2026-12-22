#!/usr/bin/env bash
# Real Docker Compose test. Only a uniquely named disposable project is modified.
set -euo pipefail
umask 077
tools=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
project="flowdraw-redis-test-$$"
history=$(mktemp -d)
export FLOWDRAW_REDIS_VOLUME="${project}_redisdata"
export COMPOSE_IGNORE_ORPHANS=true COMPOSE_REMOVE_ORPHANS=false
base=(docker compose --project-name "$project" --project-directory "$history" -f "$history/compose.yml")
source "$tools/redis-authority.sh"
cleanup() {
    "${base[@]}" rm --stop --force redis web >/dev/null 2>&1 || true
    docker volume rm "$FLOWDRAW_REDIS_VOLUME" >/dev/null 2>&1 || true
    # This directory is a private mktemp fixture, containing only this rehearsal.
    rm -rf -- "$history"
}
trap cleanup EXIT
cat > "$history/compose.yml" <<'YAML'
services:
  redis:
    image: redis:7-alpine
    network_mode: none
    command: ["redis-server", "--save", "", "--appendonly", "no"]
  web:
    image: redis:7-alpine
    network_mode: none
    entrypoint: ["sleep", "600"]
YAML

"${base[@]}" up -d --pull never
legacy=$("${base[@]}" ps -q redis)
web=$("${base[@]}" ps -q web)
legacy_volume=$(redis_volume "$legacy")
# The anonymous source volume remains attached to the original fixture during
# backup and is removed explicitly only as part of the local test cleanup.
trap 'cleanup; docker volume rm "$legacy_volume" >/dev/null 2>&1 || true' EXIT

for _ in {1..30}; do
    if docker exec "$legacy" redis-cli PING | grep -Fxq PONG; then break; fi
    sleep 1
done
[[ $(docker exec "$legacy" redis-cli --raw SET unsaved "present before AOF") == OK ]]
[[ $(docker exec "$legacy" redis-cli --raw -n 3 SET other-db "preserved" EX 600) == OK ]]

# Refuse to replace Redis if a pre-existing volume belongs to another dataset.
docker volume create "$FLOWDRAW_REDIS_VOLUME" >/dev/null
docker run --rm --network none -v "$FLOWDRAW_REDIS_VOLUME:/data" --entrypoint sh redis:7-alpine -ec 'touch /data/foreign'
if ensure_authoritative_redis; then printf '%s\n' 'Foreign volume unexpectedly accepted' >&2; exit 1; fi
[[ $("${base[@]}" ps -q redis) == "$legacy" ]]
[[ $(docker exec "$legacy" redis-cli --raw GET unsaved) == 'present before AOF' ]]
docker volume rm "$FLOWDRAW_REDIS_VOLUME" >/dev/null

# A failed archive must restart the old Redis with its latest data intact.
docker() {
    if [[ "$1" == cp ]]; then return 17; fi
    command docker "$@"
}
if ensure_authoritative_redis; then printf '%s
' 'Failed archive unexpectedly accepted' >&2; exit 1; fi
unset -f docker
for _ in {1..30}; do
    if docker exec "$legacy" redis-cli PING | grep -Fxq PONG; then break; fi
    sleep 1
done
[[ $("${base[@]}" ps -q redis) == "$legacy" ]]
[[ $(docker exec "$legacy" redis-cli --raw GET unsaved) == 'present before AOF' ]]

ensure_authoritative_redis
active=$("${base[@]}" ps -q redis)
[[ "$active" != "$legacy" && $("${base[@]}" ps -q web) == "$web" ]]
[[ -z $(redis_preflight_error "$active") && $(redis_volume "$active") == "$FLOWDRAW_REDIS_VOLUME" ]]
[[ $(docker exec "$active" redis-cli --raw GET unsaved) == 'present before AOF' ]]
[[ $(docker exec "$active" redis-cli --raw -n 3 GET other-db) == preserved ]]
[[ $(docker exec "$active" redis-cli --raw -n 3 TTL other-db) -gt 0 ]]
[[ $(find "$history" -name '*.tar' | wc -l) -eq 1 ]]
docker volume inspect "$legacy_volume" >/dev/null

ensure_authoritative_redis
[[ $("${base[@]}" ps -q redis) == "$active" ]]
[[ $(docker exec "$active" redis-cli --raw SET after-cutover latest) == OK ]]
docker restart "$active" >/dev/null
wait_for_redis_aof "$active"
[[ $(docker exec "$active" redis-cli --raw GET after-cutover) == latest ]]
[[ $(docker exec "$active" redis-cli --raw GET unsaved) == 'present before AOF' ]]
[[ $("${base[@]}" ps -q web) == "$web" ]]

# Simulate interruption after the old container was replaced. Recover from
# the named volume, without replaying the original backup over newer writes.
docker rm -f "$active" >/dev/null
ensure_authoritative_redis
recovered=$("${base[@]}" ps -q redis)
[[ $(docker exec "$recovered" redis-cli --raw GET after-cutover) == latest ]]
[[ $("${base[@]}" ps -q web) == "$web" ]]
printf 'Redis cutover preserved unsaved keys, databases, expiry, restart state, and unrelated containers.\n'

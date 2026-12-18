#!/usr/bin/env bash
set -euo pipefail

app=$1
image=$2
name="flowdraw-smoke-$app-$$"
cleanup() {
    docker rm -f "$name" "$name-db" "$name-redis" >/dev/null 2>&1 || true
    if [[ "$app" == backend ]]; then
        docker network rm "$name" >/dev/null 2>&1 || true
    fi
}
trap cleanup EXIT

wait_for() {
    for _ in {1..30}; do
        if "$@"; then return; fi
        sleep 1
    done
    docker logs "$name" 2>/dev/null || true
    return 1
}

case "$app" in
    frontend)
        docker run -d --name "$name" -e SITE_ADDRESS=http://:80 -p 127.0.0.1::80 "$image"
        port=$(docker port "$name" 80/tcp | cut -d: -f2)
        wait_for curl -fsS --max-time 3 "http://127.0.0.1:$port/"
        curl -fsS --max-time 5 "http://127.0.0.1:$port/auth/callback" | grep -i '<!doctype html>'
        [[ $(curl -sS --max-time 5 -o /dev/null -w '%{http_code}' -X POST "http://127.0.0.1:$port/mcp/diagram/generate") == 410 ]]
        ;;
    backend)
        docker network create "$name"
        docker run -d --name "$name-db" --network "$name" --network-alias db \
            -e POSTGRES_PASSWORD=test-password -e POSTGRES_DB=flowdraw postgres:16-alpine
        docker run -d --name "$name-redis" --network "$name" --network-alias redis redis:7-alpine
        wait_for docker exec "$name-db" pg_isready -h 127.0.0.1 -U postgres -d flowdraw
        database=postgres://postgres:test-password@db:5432/flowdraw
        docker run --rm --network "$name" -e DATABASE_URL="$database" "$image" \
            node node_modules/prisma/build/index.js migrate deploy
        docker run -d --name "$name" --network "$name" -p 127.0.0.1::5000 \
            -e DATABASE_URL="$database" -e REDIS_URL=redis://redis:6379 \
            -e SUPABASE_URL=http://127.0.0.1:1 -e SUPABASE_SECRET_KEY=ci-test-key \
            -e CORS_ORIGINS=http://localhost "$image"
        port=$(docker port "$name" 5000/tcp | cut -d: -f2)
        wait_for curl -fsS --max-time 3 "http://127.0.0.1:$port/health/ready"
        [[ $(curl -sS -o /dev/null -w '%{http_code}' "http://127.0.0.1:$port/diagrams/get-diagrams") == 401 ]]
        [[ $(curl -sS -o /dev/null -w '%{http_code}' "http://127.0.0.1:$port/turn/get-credentials") == 401 ]]
        ;;
    mcp)
        docker run -d --name "$name" -p 127.0.0.1::5001 "$image"
        port=$(docker port "$name" 5001/tcp | cut -d: -f2)
        wait_for curl -fsS --max-time 3 "http://127.0.0.1:$port/"
        [[ $(curl -sS -o /dev/null -w '%{http_code}' -X POST "http://127.0.0.1:$port/diagram/generate") == 410 ]]
        ;;
    *) exit 2 ;;
esac

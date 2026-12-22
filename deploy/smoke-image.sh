#!/usr/bin/env bash
set -euo pipefail

app=$1
image=$2
name="flowdraw-smoke-$app-$$"
cleanup() {
    docker rm -f "$name" "$name-db" "$name-redis" "$name-upstream" >/dev/null 2>&1 || true
    if [[ "$app" == backend || "$app" == frontend ]]; then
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

# The active browser contract, probed without credentials so route checks cannot write data.
routes=$(cat <<'ROUTES'
401 GET /diagrams/get-diagrams
401 GET /diagrams/get-collaborations
401 GET /diagrams/get/smoke-diagram
401 POST /diagrams/create
401 PATCH /diagrams/smoke-diagram/update
401 POST /diagrams/smoke-diagram/save
401 GET /diagrams/workspace
401 POST /diagrams/workspace/previews
401 PUT /diagrams/workspace/smoke-diagram/star
401 PATCH /diagrams/workspace/smoke-diagram/title
401 POST /diagrams/workspace/smoke-diagram/duplicate
401 DELETE /diagrams/workspace/smoke-diagram
401 DELETE /diagrams/workspace/smoke-diagram/membership
401 GET /invitations/count
401 GET /invitations/all-user-invitations
401 GET /invitations/filter-user-invitations?status=PENDING
401 POST /invitations/invite
401 PATCH /invitations/update-invitation-status
401 PATCH /invitations/notifications/read
401 POST /users/create
401 GET /users/profile
401 PATCH /users/profile
410 GET /turn/get-credentials?diagramId=smoke-diagram
400 GET /socket.io/?EIO=4&transport=invalid
200 GET /health/ready
ROUTES
)

check_api_routes() {
    local origin=$1 expected method path actual
    while read -r expected method path; do
        actual=$(curl -sS --max-time 5 -o /dev/null -w '%{http_code} %{content_type}' -X "$method" "$origin$path")
        if [[ "$actual" != "$expected application/json" && "$actual" != "$expected application/json;"* ]]; then
            printf '%s %s returned %s, expected JSON with HTTP %s\n' "$method" "$path" "$actual" "$expected" >&2
            return 1
        fi
    done <<< "$routes"
}

case "$app" in
    frontend)
        docker network create "$name"
        # Match methods and full URLs to catch SPA fallback, missing proxy paths and prefix rewrites.
        docker run -d --name "$name-upstream" --network "$name" --network-alias api \
            -e ROUTES="$routes" node:22-alpine node -e '
                const expected = new Map(process.env.ROUTES.split("\n").map((line) => {
                    const [status, method, path] = line.split(" ");
                    return [method + " " + path, Number(status)];
                }));
                require("node:http").createServer((req, res) => {
                    res.writeHead(expected.get(req.method + " " + req.url) ?? 404, {"Content-Type": "application/json"});
                    res.end();
                }).listen(5000);
            '
        docker run -d --name "$name" --network "$name" -e SITE_ADDRESS=http://:80 -p 127.0.0.1::80 "$image"
        port=$(docker port "$name" 80/tcp | cut -d: -f2)
        wait_for curl -fsS --max-time 3 "http://127.0.0.1:$port/"
        curl -fsS --max-time 5 "http://127.0.0.1:$port/auth/callback" | grep -i '<!doctype html>'
        curl -fsS --max-time 5 "http://127.0.0.1:$port/auth/reset" | grep -i '<!doctype html>'
        wait_for curl -fsS --max-time 3 "http://127.0.0.1:$port/health/ready"
        check_api_routes "http://127.0.0.1:$port"
        [[ $(curl -sS --max-time 5 -o /dev/null -w '%{http_code}' -X POST "http://127.0.0.1:$port/mcp/diagram/generate") == 410 ]]
        ;;
    backend)
        bash "$(dirname "${BASH_SOURCE[0]}")/tests/migrations.test.sh" "$image"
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
        check_api_routes "http://127.0.0.1:$port"
        ;;
    mcp)
        docker run -d --name "$name" -p 127.0.0.1::5001 "$image"
        port=$(docker port "$name" 5001/tcp | cut -d: -f2)
        wait_for curl -fsS --max-time 3 "http://127.0.0.1:$port/"
        [[ $(curl -sS -o /dev/null -w '%{http_code}' -X POST "http://127.0.0.1:$port/diagram/generate") == 410 ]]
        ;;
    *) exit 2 ;;
esac

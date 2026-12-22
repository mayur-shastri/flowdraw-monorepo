#!/usr/bin/env bash
# Disposable only. The host network option is for the isolated local WSL engine.
set -euo pipefail
root=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
[[ "${FLOWDRAW_DISPOSABLE_STACK:-}" == 1 ]] || { echo 'Use a disposable local Docker engine.' >&2; exit 2; }
case "${1:-}" in
  start)
    api=${2:?Pass the local API image}
    web=${3:?Pass the local web image}
    db=postgres://postgres:local-fixture-password@127.0.0.1:55433/flowdraw
    docker volume create fd-collab-redisdata >/dev/null
    docker run -d --name fd-collab-db --network host -e POSTGRES_PASSWORD=local-fixture-password \
      -e POSTGRES_DB=flowdraw postgres:16-alpine -p 55433 -c listen_addresses=127.0.0.1 >/dev/null
    docker run -d --name fd-collab-redis --network host -v fd-collab-redisdata:/data redis:7-alpine \
      --bind 127.0.0.1 --port 56379 --appendonly yes --appendfsync everysec --maxmemory-policy noeviction >/dev/null
    docker run -d --name fd-collab-identity --network host \
      -v "$root/deploy/tests/collaboration-identity.cjs:/fixture.cjs:ro" node:22-alpine node /fixture.cjs >/dev/null
    for _ in {1..30}; do
      docker exec fd-collab-db pg_isready -h 127.0.0.1 -p 55433 -U postgres >/dev/null && break
      sleep 1
    done
    docker run --rm --network host -e DATABASE_URL="$db" "$api" sh -ec '
      mkdir -p /tmp/prior/migrations
      cp prisma/schema.prisma /tmp/prior/schema.prisma
      cp prisma/migrations/migration_lock.toml /tmp/prior/migrations/
      cp -R prisma/migrations/202507* prisma/migrations/20261221000000_workspace_documents /tmp/prior/migrations/
      node node_modules/prisma/build/index.js migrate deploy --schema /tmp/prior/schema.prisma
    '
    docker exec -i -e PGPASSWORD=local-fixture-password fd-collab-db psql -h 127.0.0.1 -p 55433 \
      -U postgres -d flowdraw -v ON_ERROR_STOP=1 < "$root/deploy/tests/collaboration-fixture.sql"
    docker run --rm --network host -e DATABASE_URL="$db" "$api" sh -ec '
      mkdir -m 700 /migration-backups
      node deploy-migrations.cjs
      node deploy-migrations.cjs
    '
    docker run -d --name fd-collab-api --network host -e PORT=5000 -e DATABASE_URL="$db" \
      -e REDIS_URL=redis://127.0.0.1:56379 -e SUPABASE_URL=http://127.0.0.1:8183 \
      -e SUPABASE_SECRET_KEY=local-fixture-key -e CORS_ORIGINS=http://127.0.0.1:8182 "$api" >/dev/null
    docker run -d --name fd-collab-web --network host --add-host api:127.0.0.1 -e SITE_ADDRESS=http://:8182 "$web" >/dev/null
    for _ in {1..30}; do
      if curl -fsS http://127.0.0.1:8182/health/ready; then exit 0; fi
      sleep 1
    done
    exit 1
    ;;
  restart-check)
    # Run after the browser suite has saved, then made one more unsaved edit.
    live_revision() {
      docker exec fd-collab-api node -e '
        const redis = require("redis").createClient({ url: "redis://127.0.0.1:56379" });
        (async () => {
          await redis.connect();
          const head = JSON.parse(await redis.hGet("flowdraw:live:v1:legacy", "head") ??
            await redis.hGet("flowdraw:live:v1:legacy", "state"));
          process.stdout.write(String(head.revision));
          await redis.quit();
        })().catch(error => { console.error(error); process.exitCode = 1; });
      '
    }
    saved_revision() {
      docker exec -e PGPASSWORD=local-fixture-password fd-collab-db psql -XqAt -h 127.0.0.1 -p 55433 \
        -U postgres -d flowdraw -c 'SELECT "savedRevision" FROM "Diagram" WHERE id = '\''legacy'\'''
    }
    live=$(live_revision)
    saved=$(saved_revision)
    [[ "$live" -gt "$saved" ]]
    sleep 2
    docker restart fd-collab-redis fd-collab-api >/dev/null
    for _ in {1..30}; do
      curl -fsS http://127.0.0.1:8182/health/ready && break
      sleep 1
    done
    [[ $(live_revision) == "$live" && $(saved_revision) == "$saved" ]]
    printf '\nRedis and API restart preserved the unsaved authoritative revision.\n'
    ;;
  stop)
    docker rm -f fd-collab-web fd-collab-api fd-collab-identity fd-collab-redis fd-collab-db >/dev/null
    docker volume rm fd-collab-redisdata >/dev/null
    ;;
  *) exit 2 ;;
esac

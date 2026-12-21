#!/usr/bin/env bash
# Integration tests against disposable PostgreSQL 16 and the production API image.
set -euo pipefail
image=${1:?Pass the candidate backend image}
name="flowdraw-migration-test-$$"
archive="$name-backups"
db="$name-db"
host=postgres
port=5432
network=(--network "$name")
create_network=true
# For local rehearsals on a disposable Docker engine without a bridge.
if [[ "${FLOWDRAW_TEST_HOST_NETWORK:-0}" == 1 ]]; then
    host=127.0.0.1
    port=55437
    network=(--network host)
    create_network=false
fi
cleanup() {
    docker rm -f "$db" "$name-api" "$name-redis" "$name-identity" >/dev/null 2>&1 || true
    docker volume rm "$archive" >/dev/null 2>&1 || true
    if [[ "$create_network" == true ]]; then docker network rm "$name" >/dev/null 2>&1 || true; fi
}
trap cleanup EXIT
if [[ "$create_network" == true ]]; then docker network create "$name" >/dev/null; fi
docker volume create "$archive" >/dev/null
pgnetwork=("${network[@]}")
listen=$host
if [[ "$create_network" == true ]]; then
    pgnetwork+=(--network-alias postgres)
    listen='*'
fi
docker run -d --name "$db" "${pgnetwork[@]}" -e POSTGRES_PASSWORD=fixture-password postgres:16-alpine \
    -p "$port" -c "listen_addresses=$listen" >/dev/null
sql() {
    docker exec -i -e PGPASSWORD=fixture-password "$db" psql -XqAt -v ON_ERROR_STOP=1 -U postgres -h 127.0.0.1 -p "$port" "$@"
}
for _ in {1..30}; do
    if sql -d postgres -c 'SELECT 1' >/dev/null 2>&1; then break; fi
    sleep 1
done
sql -d postgres -c 'CREATE DATABASE fresh' -c 'CREATE DATABASE upgrade' -c 'CREATE DATABASE untracked' \
    -c 'CREATE DATABASE failed' -c 'CREATE DATABASE restored'
url() { printf 'postgresql://postgres:fixture-password@%s:%s/%s' "$host" "$port" "$1"; }
job() {
    local database=$1
    shift
    docker run --rm "${network[@]}" -e "DATABASE_URL=$(url "$database")" \
        -v "$archive:/test-backups" --entrypoint sh "$image" "$@"
}
migrate() {
    job "$1" -ec '
        chmod 700 /test-backups
        ln -s /test-backups /migration-backups
        exec node deploy-migrations.cjs
    '
}
prior_schema() {
    job "$1" -ec '
        mkdir -p /tmp/prior/migrations
        cp prisma/schema.prisma /tmp/prior/schema.prisma
        cp prisma/migrations/migration_lock.toml /tmp/prior/migrations/
        cp -R prisma/migrations/202507* /tmp/prior/migrations/
        node node_modules/prisma/build/index.js migrate deploy --schema /tmp/prior/schema.prisma >/dev/null
    '
}
seed() {
    sql -d "$1" <<'SQL'
INSERT INTO "User" (id,email,"supabaseId","updatedAt") VALUES
    ('owner','owner@example.invalid','owner',now()), ('editor','editor@example.invalid','editor',now());
INSERT INTO "Diagram" (id,title,"userId","updatedAt",elements,connections) VALUES
    ('fixture','Existing diagram','owner',now(),'[{"id":"saved","type":"rectangle"}]','[]');
INSERT INTO "Collaboration" ("userId","diagramId","accessLevel") VALUES ('editor','fixture','EDIT');
INSERT INTO "CollabInvitation" (id,"ownerId","diagramId","userId") VALUES ('invite','owner','fixture','editor');
SQL
}
archives() {
    job fresh -ec 'find /test-backups -name "*.dump" | wc -l' | tr -d '[:space:]'
}
expect_migration_failure() {
    local log status=0
    log=$(migrate "$1" 2>&1) || status=$?
    [[ "$status" -ne 0 ]]
    grep -Fxq 'FLOWDRAW_MIGRATIONS=failed' <<< "$log"
    grep -Fxq "Migration blocked: $2" <<< "$log"
}

migrate fresh | grep -Fxq 'FLOWDRAW_MIGRATIONS=applied'
[[ $(sql -d fresh -c "SELECT to_regclass('public.\"DiagramFavourite\"') IS NOT NULL") == t ]]
prior_schema upgrade
seed upgrade
[[ $(archives) == 1 ]]
migrate upgrade | grep -Fxq 'FLOWDRAW_MIGRATIONS=applied'
[[ $(archives) == 2 ]]
[[ $(sql -d upgrade -c "SELECT title || chr(58) || (elements->0->>'id') FROM \"Diagram\"") == 'Existing diagram:saved' ]]
[[ $(sql -d upgrade -c 'SELECT "accessLevel" FROM "Collaboration"') == EDIT ]]
[[ $(sql -d upgrade -c 'SELECT status::text || chr(58) || ("readAt" IS NULL)::text FROM "CollabInvitation"') == PENDING:true ]]
sql -d upgrade -c "INSERT INTO \"DiagramFavourite\" VALUES ('editor','fixture')"
migrate upgrade | grep -Fxq 'FLOWDRAW_MIGRATIONS=up_to_date'
[[ $(archives) == 2 ]]

status=0
unsafe=$(job upgrade -ec '
    mkdir prisma/migrations/20990101000000_manual
    printf "%s\n" "BEGIN; SET LOCAL lock_timeout = '\''5s'\''; SET LOCAL statement_timeout = '\''120s'\''; DROP TABLE \"Diagram\"; COMMIT;" \
        > prisma/migrations/20990101000000_manual/migration.sql
    node -e '\''const fs=require("node:fs"), crypto=require("node:crypto"), policy="./prisma/migration-policy.json";
        const p=require(policy); p.automatic["20990101000000_manual"]=crypto.createHash("sha256")
        .update(fs.readFileSync("./prisma/migrations/20990101000000_manual/migration.sql")).digest("hex");
        fs.writeFileSync(policy,JSON.stringify(p));'\''
    exec node deploy-migrations.cjs
' 2>&1) || status=$?
[[ "$status" -ne 0 ]]
grep -Fxq 'Migration blocked: manual_migration_required:20990101000000_manual' <<< "$unsafe"
[[ $(archives) == 2 ]]

# Verify the protected archive actually restores the pre-change rows.
job restored -ec '
    cd /test-backups
    sha256sum -c ./*.sha256
    # The second backup is the seeded upgrade (the first is empty).
    archive=$(ls -1t ./*.dump | head -1)
    export PGHOST="'"$host"'" PGPORT="'"$port"'" PGUSER=postgres PGPASSWORD=fixture-password
    pg_restore --exit-on-error --dbname=restored "$archive" >/dev/null
'
[[ $(sql -d restored -c 'SELECT title FROM "Diagram"') == 'Existing diagram' ]]
[[ $(sql -d restored -c "SELECT to_regclass('public.\"DiagramFavourite\"') IS NULL") == t ]]

sql -d untracked -c 'CREATE TABLE existing_data (id integer)'
expect_migration_failure untracked baseline_required
[[ $(archives) == 2 ]]
prior_schema failed
seed failed
sql -d failed -c 'CREATE TABLE "DiagramFavourite" (id integer)'
expect_migration_failure failed prisma_migrate_failed
[[ $(archives) == 3 ]]
[[ $(sql -d failed -c 'SELECT title FROM "Diagram"') == 'Existing diagram' ]]
[[ $(sql -d failed -c "SELECT count(*) FROM information_schema.columns WHERE table_name='CollabInvitation' AND column_name='readAt'") == 0 ]]
expect_migration_failure failed migration_history_mismatch

sql -d upgrade -c 'SELECT pg_advisory_lock(790214, 10822);' -c 'SELECT pg_sleep(12);' >/dev/null &
holder=$!
for _ in {1..30}; do
    if [[ $(sql -d upgrade -c "SELECT count(*) FROM pg_locks WHERE locktype='advisory' AND classid=790214 AND objid=10822 AND granted") == 1 ]]; then break; fi
    sleep 0.2
done
expect_migration_failure upgrade database_lock_busy
wait "$holder"
[[ $(archives) == 3 ]]

# Boot the production application against the upgraded database and read
# an existing shared drawing through the normal authorization path.
redis_port=6379
identity_port=8080
redis_host=redis
identity_host=identity
redis_listen='*'
redis_network=("${network[@]}" --network-alias redis)
identity_network=("${network[@]}" --network-alias identity)
if [[ "$create_network" == false ]]; then
    redis_network=("${network[@]}")
    identity_network=("${network[@]}")
    redis_host=127.0.0.1
    identity_host=127.0.0.1
    redis_listen=127.0.0.1
    redis_port=56387
    identity_port=51837
fi
docker run -d --name "$name-redis" "${redis_network[@]}" redis:7-alpine \
    --bind "$redis_listen" --port "$redis_port" --appendonly no >/dev/null
docker run -d --name "$name-identity" "${identity_network[@]}" -e "FIXTURE_PORT=$identity_port" \
    -e "FIXTURE_HOST=${identity_host/#identity/0.0.0.0}" --entrypoint node "$image" -e '
    require("node:http").createServer((req, res) => {
        if (req.url !== "/auth/v1/user" || req.headers.authorization !== "Bearer release-fixture-editor") {
            res.writeHead(401).end();
            return;
        }
        res.writeHead(200, {"Content-Type":"application/json"}).end(JSON.stringify({
            id: "editor", email: "editor@example.invalid", user_metadata: {}, app_metadata: {}
        }));
    }).listen(Number(process.env.FIXTURE_PORT), process.env.FIXTURE_HOST);
' >/dev/null
docker run -d --name "$name-api" "${network[@]}" -e PORT=51838 -e "DATABASE_URL=$(url upgrade)" \
    -e "REDIS_URL=redis://$redis_host:$redis_port" -e "SUPABASE_URL=http://$identity_host:$identity_port" \
    -e SUPABASE_SECRET_KEY=release-fixture-key "$image" >/dev/null
healthy=false
for _ in {1..30}; do
    if docker exec "$name-api" wget -q -T 2 -O /dev/null http://127.0.0.1:51838/health/ready; then
        healthy=true; break
    fi
    sleep 1
done
[[ "$healthy" == true ]]
docker exec "$name-api" node -e '
    const assert = require("node:assert/strict");
    fetch("http://127.0.0.1:51838/diagrams/get/fixture", {headers:{Authorization:"Bearer release-fixture-editor"}})
        .then(async response => {
            assert.equal(response.status, 200);
            const drawing = await response.json();
            assert.equal(drawing.title, "Existing diagram");
            assert.equal(drawing.accessLevel, "EDIT");
            assert.equal(drawing.elements[0].id, "saved");
        }).catch(error => { console.error(error); process.exitCode = 1; });
'
echo 'Migration database integration tests passed'

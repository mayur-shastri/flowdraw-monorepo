# Phase 2C Redis migration and release runbook

Production activation requires a reviewed maintenance window. The runtime directory remains configuration-only at `/opt/flowdraw`. Keep the `flowdraw` project, PostgreSQL volume, Caddy edge and FileVault in place. Ordinary releases still replace only the selected image digest.

## Prepare before the first main push

1. Drain or cancel pending release and rollback jobs from pre-2C workflow versions. Record the current release manifest and verified image digests, and verify database backup/restore readiness and Prisma history. Retain both pre-cutover images as records of the old system.
2. Ask collaborators to explicitly save and close editors. Preserve any important local work from old tabs before reloading them. Keep the workflow paused during the Redis maintenance step.
3. Under the same release lock used by CD, back up the production Compose file in the private release history. Incorporate the Redis stanza and named `redisdata` volume from [the overlay](../deploy/compose.redis-authority.yml) into the VPS's existing `compose.yml`. Preserve its other settings, services, networks and volume declarations. The overlay documents runtime configuration and can be discarded after transferring the settings.
4. Validate the configuration and recreate **only Redis**. Pre-2C Redis contains signaling metadata. Preserve the old anonymous volume for investigation. Use the following session to take the lock, edit the configuration and restart Redis before releasing the lock.

```sh
cd /opt/flowdraw
exec 9>release-history/flowdraw.lock
flock -w 1800 9
cp -p compose.yml release-history/compose.pre-phase-2c.yml
# Incorporate the reviewed Redis stanza and volume before continuing.
docker compose --project-name flowdraw --env-file .env -f compose.yml config --quiet
docker compose --project-name flowdraw --env-file .env -f compose.yml up -d --no-deps --force-recreate redis
redis_container=$(docker compose --project-name flowdraw --env-file .env -f compose.yml ps -q redis)
docker inspect --format '{{range .Mounts}}{{if eq .Destination "/data"}}{{.Name}}{{end}}{{end}}' "$redis_container"
docker exec "$redis_container" redis-cli --raw CONFIG GET appendonly appendfsync maxmemory-policy
docker exec "$redis_container" redis-cli INFO persistence
flock -u 9
```

Expected results are `flowdraw_redisdata`, AOF enabled, `everysec`, `noeviction`, and healthy persistence status. Set alerts for disk headroom, Redis memory usage, failed AOF writes, and API readiness. The deployment checks the mount and all three Redis settings before activating an authoritative API. Phase 2C requires no new application secrets, OAuth callbacks, or Supabase settings. Existing TURN settings can be removed from the VPS after the reviewed release.

## First authoritative release and rollback

The existing automatic workflow backs up the database, runs the reviewed additive Prisma migration, verifies the API, then rolls out the corresponding web image. The release script writes `release-history/flowdraw.collaboration-floor` under the release lock **before** the first authoritative API can start. Both services thereafter require the authoritative capability label verified from the immutable candidate image. The workflow rejects incompatible defaults and historical overrides. Activation fences older API and web release positions and reserves the matching first web build. It never reverses a database migration or rolls back automatically.

- If Redis preflight fails, finish the Redis maintenance steps and rerun the release. The current release script permits that exact commit and digest to retry, while keeping older runs fenced. Runs started before this retry support need a new release commit. Telegram is optional.
- If the migration fails before activation, the running API remains in place and the floor is not created. Investigate the migration and backup report before retrying.
- If first API startup or readiness fails after the floor is written, use the rollback workflow with service `api` and the exact `initial_api` digest recorded in the floor file after resolving the dependency or configuration failure. This reinstalls the first compatible image even when the current container is stopped or missing. If that digest is defective, ship an authoritative fix-forward image. There is no prior compatible default at this point.
- If the first web image fails, keep the API and Redis state intact. Repair the initial compatible web image or explicitly retry its published digest through the rollback workflow. An older frontend cannot save its legacy snapshot.
- Once two compatible images have been verified for a service, normal manual rollback can select the previously verified compatible digest.
- After Redis loss or restore, stop application writes, keep a copy of the failed volume/AOF files, and preserve browser recovery bundles. Compare durable save metadata and restored Redis lineages. If the restored live state cannot be trusted, keep it quarantined and initialize a fresh live store from PostgreSQL. Old tabs then report a new generation and retain their recovery data for review. Manually reconcile edits before marking the incident resolved. Removing the floor and re-enabling legacy writes is a separate data-reconciliation decision outside the rollback workflow.

## Smoke test after the reviewed cutover

- Open an existing diagram with owner, editor and viewer accounts. Confirm roles, invitations, online presence and cursors.
- Change different shapes in two editor tabs, then verify a stale change to the same shape is rejected. Reload and reconnect both tabs.
- Confirm live edits appear to collaborators without updating the dashboard's saved preview. Explicitly Save, reopen, and verify the saved preview. Check that a viewer cannot Save.
- Check the release manifest, backups, Redis persistence status and app readiness. Verify that rollback rejects an incompatible previous digest using the rehearsal, not a production image replacement.

## Disposable local rehearsal

Build `fd-release-api` and `fd-release-web` using the production Dockerfiles. Use `http://127.0.0.1:8182` for the frontend API build argument, `http://127.0.0.1:8183` for Supabase and a local fixture publishable key. On an isolated Linux Docker engine run:

```sh
FLOWDRAW_DISPOSABLE_STACK=1 bash deploy/tests/collaboration-stack.sh start fd-release-api fd-release-web
FLOWDRAW_TEST_ORIGIN=http://127.0.0.1:8182 node apps/frontend/tests/collaboration.browser.cjs
FLOWDRAW_DISPOSABLE_STACK=1 bash deploy/tests/collaboration-stack.sh restart-check
FLOWDRAW_DISPOSABLE_STACK=1 bash deploy/tests/collaboration-stack.sh stop
```

The fixture uses real PostgreSQL and Redis, production Caddy routing, and a synthetic localhost identity service. Set `FLOWDRAW_PLAYWRIGHT_MODULE` or `FLOWDRAW_CHROME` when using an explicitly installed browser or Playwright module. Run `deploy/tests/migrations.test.sh` against the API image for additional backup and initialization cases. Run `deploy/tests/release.test.sh` to rehearse first-activation startup failure, incompatible rollback rejection and recovery using the recorded compatible digest.

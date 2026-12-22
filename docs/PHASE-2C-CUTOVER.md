# Phase 2C Redis migration and release runbook

Production activation requires a reviewed maintenance window. The runtime directory remains configuration-only at `/opt/flowdraw`. Keep the `flowdraw` project, PostgreSQL volume, Caddy edge and FileVault in place. Ordinary releases still replace only the selected image digest.

## Before the first authoritative release

1. Drain any pre-2C release or rollback jobs. Record the current release manifest and verified images. Confirm the production database backup directory, restore readiness, and Prisma history.
2. Have collaborators save and close old editor tabs. The first migration briefly interrupts Redis-backed collaboration. Existing PostgreSQL state, the shared edge, and FileVault remain in place.
3. Start a new release. The earlier blocked workflow predates automatic Redis setup.

The API release streams the [versioned Redis overlay](../deploy/compose.redis-authority.yml) and migration helper, then applies them under the existing VPS release lock. No edit to the VPS base Compose file or permanent workflow overlay is required. Existing configuration for other services remains in use.

Before replacing legacy Redis, the helper enables AOF on the running server, waits for its initial rewrite, and stops Redis gracefully so it flushes later writes. It retains the old volume and creates a private copy of the stopped data in release history. It copies the data into the named external volume and recreates only the Redis service with `appendonly yes`, `appendfsync everysec`, and `maxmemory-policy noeviction`. The release checks the Redis settings and volume before running Prisma or replacing the API. Repeat releases leave a healthy, matching Redis container in place.

Operator checks after the first release:

```sh
cd /opt/flowdraw
redis_container=$(docker compose --project-name flowdraw --env-file .env -f compose.yml ps -q redis)
docker inspect --format '{{range .Mounts}}{{if eq .Destination "/data"}}{{.Name}}{{end}}{{end}}' "$redis_container"
docker exec "$redis_container" redis-cli --raw CONFIG GET appendonly appendfsync maxmemory-policy
docker exec "$redis_container" redis-cli INFO persistence
```

Expected results are `flowdraw_redisdata`, AOF enabled, `everysec`, `noeviction`, and healthy persistence. Use `docker restart` for a routine restart of that Redis container so its configured mount and command are retained. Use CD for recreation with the versioned settings. Preserve release-history Redis archives and the legacy volume until the cutover is verified. Monitor disk headroom, Redis memory, AOF write failures, and API readiness.

## First authoritative release and rollback

The existing automatic workflow backs up the database, runs the reviewed additive Prisma migration, verifies the API, then rolls out the corresponding web image. The release script writes `release-history/flowdraw.collaboration-floor` under the release lock **before** the first authoritative API can start. Both services thereafter require the authoritative capability label verified from the immutable candidate image. The workflow rejects incompatible defaults and historical overrides. Activation fences older API and web release positions and reserves the matching first web build. It never reverses a database migration or rolls back automatically.

- If Redis setup or preflight fails, check the release output before retrying the same commit and digest. A failed copy leaves the legacy source and archive available. The helper refuses a target volume belonging to a different dataset. If Redis was recreated, keep its named volume in place and resolve the startup issue before retrying. Runs started before automatic Redis setup need a new release commit.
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

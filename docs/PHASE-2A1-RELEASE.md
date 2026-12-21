# Phase 2A.1 release rehearsal

## Candidate and collaboration findings

`d9c0701` is an ancestor of `phase-2a1/product-foundation`. The branch contains every commit on the local main branch at validation time. The deployment workflow definitions are unchanged. The image smoke route matrix includes the Phase 2A.1 API prefixes.

Both production Dockerfiles from `e3cd5df` built locally on Docker Engine 28.5.2 in WSL2. The test stack ran the resulting Caddy web and Node API images alongside PostgreSQL 16 and Redis 7. It used isolated local services, host networking with `api` mapped to the test API, and a synthetic identity provider. It did not exercise the VPS edge or its Docker network.

- Prisma applied the 12 earlier migrations, the fixture inserted existing users, diagrams and collaborations, and the candidate applied only `20261221000000_workspace_documents` on top. Prisma status reported an up-to-date database. The API then read the existing drawing and membership rows.
- Caddy served the SPA at the landing page, drawing URL, OAuth callback and password reset route and proxied the full API response matrix. The image readiness path verified PostgreSQL and Redis. Authenticated Socket.IO WebSocket upgrade, room admission, offer delivery and rejection of an unrelated user passed.
- The running API accepted a uniquely matched mixed-case invite, returned a JSON 404 for a missing recipient, rejected a duplicate and blocked unrelated acceptance. Reading the notification left the invite pending. Acceptance and repeat acceptance succeeded and granted editor access.
- Chrome used the production bundle to open a legacy diagram, reload with corrupt local selection data, recover from a timed-out request, and reopen from the dashboard. A same-host owner and editor connected over WebRTC and the editor received an unsaved rectangle from the owner. The broader screenshot suite uses synthetic browser fixtures, including the existing development-only assistant mock.
- All 147 workspace tests passed again. Hosted Supabase and real cross-network TURN remain manual release gates.

A controlled WebRTC test delivered an offer and an ICE candidate while the first peer connection was still being initialized. Both handlers started connection creation for the same peer. The second connection displaced the one that answered the offer, and the candidate was left unapplied. This reproduced against the imported frontend (`8bbad08`), the deployed code lineage through `d9c0701`, and Phase 2A.1. The duplicate-connection defect predates the migration. The cause of the earlier production incident remains unconfirmed without its browser ICE diagnostics and timing.

Socket.IO carries room admission, offers, answers, and ICE candidates. A successful HTTP or WebSocket health probe does not establish that browsers can exchange diagram data. Direct WebRTC normally uses STUN. Networks that cannot make a direct connection need a working TURN relay. The current backend constructs the ICE URLs itself. `TURN_URL` must be a bare TURN hostname, and `TURN_SECRET` must match the relay's shared authentication secret. If either setting is missing, the backend only supplies STUN. Confirm the advertised TURN host and port, then check for a relay candidate and a successful selected pair from two networks that need TURN. Record signal order and connection states without storing credentials or complete SDP.

## Before merging

1. Verify the candidate images and the one pending migration on a restored database using the published candidate digest or a reviewed local image. Keep the current web and API digests and verify a restorable PostgreSQL backup. Main automatically deploys after CI.
2. Keep the existing VPS Compose project `flowdraw`, app services `web` and `api`, and existing database, Redis, Caddy, and volumes. Phase 2A.1 requires no new app environment variables. Verify the frontend build uses the public FlowDraw origin as `VITE_BACKEND_URL` (GitHub `BACKEND_URL`) and the matching Supabase public configuration. Verify `CORS_ORIGINS`, `REDIS_URL`, `DATABASE_URL`, and existing Supabase server settings through the configured environment. Keep secrets out of shell output.
3. In Supabase Auth, verify the public site URL, enable email/password and confirmation, and configure working SMTP and the existing provider rate limits. Allowlist `https://flowdraw.mayurshastri.xyz/auth/callback` and `https://flowdraw.mayurshastri.xyz/auth/reset`, plus the exact staging equivalents. Keep Google's existing redirect to the Supabase provider callback. The app's Google return path remains `/auth/callback`. [Password auth](https://supabase.com/docs/guides/auth/passwords) · [Custom SMTP](https://supabase.com/docs/guides/auth/auth-smtp)
4. In production-equivalent staging, use controlled mailboxes to test registration, verification and first sign-in, existing email login, invalid credentials, password reset and an expired link, Google sign-in with both a new and an existing account, expiry, refresh and logout. Confirm that a different identity never gains an existing user's diagrams. Hosted authentication remains a release gate.
5. Test an owner, editor, viewer, and unrelated account. Invite an existing editor using mixed-case email, read the notification while leaving the invitation pending, accept and reopen the shared diagram, then reject another invitation. Check who can rename, duplicate, save, and delete. Confirm search, previews, favourites, and notification counts are scoped to the signed-in member.
6. Use different browsers on separate networks. Open the same diagram in sequence and nearly simultaneously. Draw in both editors, check that a viewer receives changes, and reload and reconnect. Confirm the selected ICE pair on a network that needs TURN. Verify Save persists a diagram across a new session and the supported export opens.

## Explicit database migration

Apply the additive migration before merging, after validation and approval for production. Use an immutable candidate API image that contains `20261221000000_workspace_documents`. A previous API image does not contain it. From the production deployment directory, use the existing service configuration with this temporary image override. The one-off process inherits the API service's database settings and network.

```sh
cd /opt/flowdraw
export FLOWDRAW_MIGRATION_IMAGE='ghcr.io/<owner>/flowdraw-api@sha256:<candidate-digest>'
docker pull "$FLOWDRAW_MIGRATION_IMAGE"
docker compose -p flowdraw --env-file .env -f compose.yml -f - run --rm --no-deps -T api \
  node node_modules/prisma/build/index.js migrate deploy <<'COMPOSE'
services:
  api:
    image: ${FLOWDRAW_MIGRATION_IMAGE:?set the approved API image reference}
COMPOSE
docker compose -p flowdraw --env-file .env -f compose.yml -f - run --rm --no-deps -T api \
  node node_modules/prisma/build/index.js migrate status <<'COMPOSE'
services:
  api:
    image: ${FLOWDRAW_MIGRATION_IMAGE:?set the approved API image reference}
COMPOSE
```

After an approved merge, confirm the recorded web and API digests, health endpoint, SPA callbacks, and JSON responses on the new API routes. Repeat hosted authentication, one owner/editor flow, reload, and cross-network collaboration. If images fail, use the existing manual rollback workflow and retain the additive schema. [Manual rollback](ROLLBACK.md)

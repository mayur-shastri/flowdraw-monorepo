# Production cutover (AUTHORIZATION REQUIRED)

Do not perform any step below until explicitly authorized. The current
production deployment (three original repos) is live and must not be
disturbed beforehand.

## Preconditions

- [ ] New GitHub repository created; this monorepo pushed to its `main`.
- [ ] Secrets + variables created per `docs/SECRETS.md` (copy values).
- [ ] Each GHCR package flipped to public after its first CI push.
- [ ] `deploy/.env` prepared on the VPS (from `deploy/.env.example`).
- [ ] Maintenance window announced (2 × short read-only blips expected).

## Procedure

1. Push to `main`. Confirm all three workflows succeed and the new GHCR
   images exist (`:main` + `:<sha>` for frontend, backend, mcp).
2. On the VPS (as the deploy user, NOT root):
   ```bash
   git clone <new-repo-url> /opt/flowdraw-monorepo
   cd /opt/flowdraw-monorepo
   cp /path/to/prepared/.env deploy/.env && chmod 600 deploy/.env
   export GH_OWNER=<new-owner> TAG=main
   docker compose -f deploy/compose.yml -f deploy/compose.ghcr.yml pull
   docker compose -f deploy/compose.yml -f deploy/compose.ghcr.yml up -d
   ```
   The stack starts on fresh named volumes; the live Postgres data in the
   old `flowdraw_pgdata` volume is untouched.
3. Migrate data: stop writes briefly (edge 503 page or firewall), then
   ```bash
   # from the OLD stack dir (/opt/flowdraw):
   docker compose exec -T db pg_dump -U flowdraw flowdraw > /tmp/flowdraw.sql
   # into the NEW stack:
   cat /tmp/flowdraw.sql | docker compose -f deploy/compose.yml exec -T db \
     psql -U flowdraw flowdraw
   ```
   Prisma `migrate deploy` runs automatically at api boot (idempotent).
4. Repoint the edge proxy: in `deploy/edge/edge.Caddyfile`, the
   `flowdraw.mayurshastri.xyz` block already routes to `flowdraw-web-1`
   by container name — move `deploy/edge/edge.compose.yml` + Caddyfile to
   the new compose dir, attach the shared `filevault_app` network, and
   restart the edge. Verify `https://flowdraw.mayurshastri.xyz/` +
   register → login → upload roundtrip.
5. End-to-end proof: push a visible footer change through one app repo
   path and confirm it reaches the live URL via CI (mirrors the old
   milestone from the runbook).

## Post-cutover

- Keep the old `/opt/flowdraw` stack stopped (not deleted) for one week.
- Delete it only after the rollback window closes (see ROLLBACK.md).

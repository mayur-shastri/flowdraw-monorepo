# Rollback

The cutover is designed so rollback is a single repoint with zero data
loss: the old stack, its volumes, and its database are never modified.

## Fast rollback (new stack misbehaves, old stack intact)

1. Restart the old stack (it was stopped, not deleted):
   ```bash
   cd /opt/flowdraw && docker compose up -d
   ```
2. Repoint the edge proxy back: the `flowdraw.mayurshastri.xyz` block
   routes by container name, so restart the edge attached to the old
   compose network (or restore the previous edge files from git).
3. Verify the live URL, then stop the new stack:
   ```bash
   cd /opt/flowdraw-monorepo
   docker compose -f deploy/compose.yml down
   ```

Data written to the new Postgres between cutover and rollback lives in
the new `pgdata` volume. If any user data landed there, dump it and
replay into the old DB before restarting the old stack (same
`pg_dump | psql` pattern as CUTOVER.md, in reverse).

## Full revert (cutover was a mistake)

- `git revert` the offending commit(s) on the new repo `main`; CI
  redeploys the reverted images to the new stack, or fast-roll back
  above and fix forward.
- GHCR images are immutable per SHA: pin `TAG=<known-good-sha>` in the
  deploy command to run any previously verified image.

## What is never at risk

- Production database rows (old volume untouched; dumps are read-only).
- DNS, TLS certificates (edge/Caddy volumes persist).
- Supabase project, keys, and auth configuration (external to both stacks).

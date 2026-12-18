# Application rollback

Before cutover, verify legacy and new applications against the same restored database schema. Seed the current manifest with verified previous GHCR digests, rather than resolving the mutable `:main` tags later. Retain matching images and rehearse switching back after accepting a new write.

Promotion saves the previous `/opt/flowdraw/release.env` in `release-history` before applying an image. After successful checks, it changes only the selected application's manifest entry. If startup or readiness fails, the active manifest stays on the previous approved state. Use the recorded receipt and the manual workflow's `rollback` action with the affected service and its previous digest to restore the actual container. The rollback can use a verified legacy web or API digest. For an MCP service added for the first time, select MCP with `absent`; the script stops only that project/service container and removes its manifest entry.

Rollback runs against the same Postgres database and volumes, preserving compatible writes made after promotion. Leave Redis, the shared edge proxy, FileVault and other application services in place. If a schema change cannot be read safely by the old binary, require a separately rehearsed compatibility or data-reconciliation plan before releasing it. A restore from an older backup alone omits later writes.

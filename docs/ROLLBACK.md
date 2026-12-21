# Application rollback

Before cutover, verify legacy and new applications against the same restored database schema. Seed the current manifest with verified previous GHCR digests, rather than resolving the mutable `:main` tags later. Retain matching images and rehearse switching back after accepting a new write.

Promotion saves the previous `/opt/flowdraw/release.env` in `release-history` before applying an image. After successful checks, it changes only the selected application's manifest entry. If startup or readiness fails, the failure report identifies the last verified image, attempted image, observed container state, receipt, and exact manual workflow inputs. The manifest stays on the previous approved state until an operator acts.

Dispatch the reported rollback manually. The target can be stopped, unhealthy, or missing. The other required services must be running in the selected Compose project. Use the verified previous digest, including a legacy web or API digest where applicable. For MCP's first deployment, use `absent` to stop only that project/service container and remove its manifest entry.

Rollback runs against the same Postgres database and volumes, preserving compatible writes made after promotion. Leave Redis, the shared edge proxy, FileVault and other application services in place. If a schema change cannot be read safely by the old binary, require a separately rehearsed compatibility or data-reconciliation plan before releasing it. A restore from an older backup alone omits later writes.

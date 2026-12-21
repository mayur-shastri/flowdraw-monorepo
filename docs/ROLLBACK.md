# Application rollback

Dispatch **Roll back production application** from `main`. Choose `web` or `api` and leave the image blank for the default behavior.

- If the running container matches the last verified image and is running without a failing health status, restore the preceding verified image.
- If the selected container has a different image, is unhealthy, is stopped, or is missing, restore the last verified image. This covers a failed deployment whose candidate never entered the manifest.
- To choose a different historical image, enter its complete `ghcr.io/...@sha256:...` reference. Retain rollback images in GHCR. If a pull fails, rollback can use the exact digest from the VPS image cache. The only legacy exception is the exact bootstrap digest preserved for that service in `release-history/legacy.env`.

The script takes a project-wide lock before reading or writing release state. A per-service order file records the ancestor count of the latest attempted `main` release. A manual rollback fences pending automatic runs through its dispatch revision. Only newer main commits can deploy after it. Keep main fast-forward-only by disabling force pushes. A stale manual dispatch must be retried from current main.

The script reports failure with the last verified digest, attempted digest, observed container state and image identity, receipt path, and explicit manual rollback inputs. It never rolls back automatically. The manifest changes atomically only after image identity and readiness pass. It records current and previous verified digests and OCI Git revisions. Bootstrap images without a known commit are marked `legacy`. After a failed automatic attempt, rerunning the same main revision is skipped. Use rollback for recovery or merge a new affected commit to deploy a fix.

Rollback recreates only the selected service and keeps PostgreSQL data, Redis, Caddy, FileVault, and volumes intact. It neither runs database migrations nor changes Git history. Image-only recovery assumes the prior app can read and write the current schema.

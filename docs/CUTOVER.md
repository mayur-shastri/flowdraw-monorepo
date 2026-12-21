# Production cutover

Main authorizes automatic web and API deployment. Before merging the workflows, configure the [Actions and GHCR credentials](SECRETS.md) and [database migration setup](DATABASE-MIGRATIONS.md), rehearse on a separate Compose project with a restored database, verify old and new image compatibility, and disable legacy deploy jobs. Reviewed additive migrations run in a guarded one-off job before the API replacement. High-risk migrations require a separate operation.

## VPS prerequisites

The deployment user needs Docker access, write access to `/opt/flowdraw` and its release files, Bash, `flock` (util-linux), curl, and coreutils (including `base64` and `mktemp`). Keep the existing `compose.yml`, `.env`, and edge files. Retain the existing verified legacy image digests in `release.env` through first cutover. The first release preserves those pins under the release lock in `release-history/legacy.env`.

Each Actions run checks out its triggering revision and sends the release script and Compose overlay over SSH. They are unpacked in a private temporary directory and cleaned up at the end of the remote command. Changes merged to main take effect on the next applicable deployment or rollback. No script installation, server checkout, or per-commit bundle upload is required.

## What the first and subsequent deployments do

The VPS still runs Compose project `flowdraw` from `/opt/flowdraw`. The script overlays the selected image on the existing configuration and recreates that service with `--no-deps`. Web keeps `127.0.0.1:8082:80`, while PostgreSQL keeps `flowdraw_pgdata`. Redis, the shared Caddy edge, the existing networks, and FileVault remain outside application recreation. MCP and the embedded agent have no production deployment path.

The API overlay starts `node dist/index.js` in either image family. This bypasses the legacy image's automatic migration wrapper even during emergency restoration. Verify authenticated browser flows, collaboration, and FileVault routing during the first cutover. [Rollback](ROLLBACK.md)

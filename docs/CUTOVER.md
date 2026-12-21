# Production cutover

Main authorizes automatic web and API deployment. Before enabling this version of the workflows on main, set up the VPS release tools and credentials once. Rehearse on a separate Compose project and restored database, verify old and new image compatibility, and disable the legacy deployment workflows so they cannot replace monorepo containers. Any database migration is a separate, explicitly planned operation.

## One-time VPS setup

The deployment user needs Docker access, write access to `/opt/flowdraw` and its release files, Bash, `flock` (util-linux), and curl. Keep the existing `compose.yml`, `.env`, and edge files. The existing `release.env` already contains the verified legacy web and API digests. Retain both images in GHCR for emergency recovery.

From the monorepo checkout, run these commands in Bash with the same SSH account configured for Actions:

```bash
VPS=deployment-user@vps-host
stage=$(ssh "$VPS" 'mktemp -d /tmp/flowdraw-release.XXXXXX')
scp deploy/release.sh deploy/compose.ghcr.yml "$VPS:$stage/"
ssh "$VPS" bash -s -- "$stage" <<'VPS_SETUP'
set -euo pipefail
stage=$1
cd /opt/flowdraw
test -w . && test -r .env && test -r compose.yml && test -r release.env
command -v flock curl >/dev/null
docker compose version
install -d -m 0750 deploy
install -d -m 0700 release-history
exec 9>release-history/flowdraw.lock
flock -w 1800 9
if [[ ! -f release-history/legacy.env ]]; then
    grep -E '^WEB_IMAGE=ghcr\.io/mayur-shastri/flowdraw-frontend@sha256:[0-9a-f]{64}$' release.env >/dev/null
    grep -E '^API_IMAGE=ghcr\.io/mayur-shastri/flowdraw-backend@sha256:[0-9a-f]{64}$' release.env >/dev/null
    # Save only the exact verified bootstrap references.
    grep -E '^(WEB|API)_IMAGE=' release.env > release-history/legacy.env.new
    chmod 0600 release-history/legacy.env.new
    mv release-history/legacy.env.new release-history/legacy.env
fi
bash -n "$stage/release.sh"
install -m 0750 "$stage/release.sh" deploy/release.sh.new
install -m 0640 "$stage/compose.ghcr.yml" deploy/compose.ghcr.yml.new
mv deploy/compose.ghcr.yml.new deploy/compose.ghcr.yml
mv deploy/release.sh.new deploy/release.sh
rm -- "$stage/release.sh" "$stage/compose.ghcr.yml"
rmdir -- "$stage"
VPS_SETUP
```

The setup command only installs files. Rerun it from the reviewed checkout when `release.sh` or `compose.ghcr.yml` changes. It retains the original bootstrap references. Application commits reuse the installed tooling, and old per-commit bundle directories are no longer used. Configure the [Actions and GHCR credentials](SECRETS.md) before merging the automatic deployment workflow.

## What the first and subsequent deployments do

The VPS still runs Compose project `flowdraw` from `/opt/flowdraw`. The script overlays the selected image on the existing configuration and recreates that service with `--no-deps`. Web keeps `127.0.0.1:8082:80`, while PostgreSQL keeps `flowdraw_pgdata`. Redis, the shared Caddy edge, the existing networks, and FileVault remain outside application recreation. MCP and the embedded agent have no production deployment path.

The API overlay starts `node dist/index.js` in either image family. This bypasses the legacy image's automatic migration wrapper even during emergency restoration. Verify authenticated browser flows, collaboration, and FileVault routing during the first cutover. [Rollback](ROLLBACK.md)

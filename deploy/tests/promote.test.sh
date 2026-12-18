#!/usr/bin/env bash
set -euo pipefail

bundle=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
root=$(mktemp -d)
mkdir "$root/bin"
cleanup() {
    rm -f -- "$root/bin/docker" "$root/bin/flock" "$root/bin/curl" "$root/bin/sleep" \
        "$root/.env" "$root/compose.yml" "$root/release.env" "$root/calls" "$root"/release-history/*
    rmdir -- "$root/bin" "$root/release-history" "$root" 2>/dev/null || true
}
trap cleanup EXIT
touch "$root/.env" "$root/compose.yml"
export FLOWDRAW_ROOT=$root REGISTRY_OWNER=test-owner MOCK_CALLS="$root/calls"
export PATH="$root/bin:$PATH"

cat > "$root/bin/docker" <<'MOCK'
#!/usr/bin/env bash
printf '%s\n' "$*" >> "$MOCK_CALLS"
case "$1 $2" in
    'inspect --format'|'image inspect') printf 'sha256:verified\n' ;;
    'ps -q') printf 'aabbcc\n' ;;
    'compose --project-name')
        case " $* " in *' ps -q '*) printf 'aabbcc\n' ;; esac
        ;;
esac
MOCK
cat > "$root/bin/curl" <<'MOCK'
#!/usr/bin/env bash
case "${!#}" in
    */auth/callback) printf '<!doctype html>' ;;
    */mcp/diagram/generate) printf '410' ;;
    *) printf '%s' "${MOCK_STATUS:-401}" ;;
esac
MOCK
printf '#!/usr/bin/env bash\nexit 0\n' > "$root/bin/flock"
cp "$root/bin/flock" "$root/bin/sleep"
chmod +x "$root/bin/"*

digest=$(printf '%064d' 1)
legacy_web="ghcr.io/mayur-shastri/flowdraw-frontend@sha256:$digest"
legacy_api="ghcr.io/mayur-shastri/flowdraw-backend@sha256:$digest"
web="ghcr.io/test-owner/flowdraw-web@sha256:$digest"
api="ghcr.io/test-owner/flowdraw-api@sha256:$digest"
mcp="ghcr.io/test-owner/flowdraw-mcp@sha256:$digest"
printf 'WEB_IMAGE=%s\nAPI_IMAGE=%s\n' "$legacy_web" "$legacy_api" > "$root/release.env"

bash "$bundle/promote.sh" promote web "$web"
grep -Fx "WEB_IMAGE=$web" "$root/release.env"
grep -Fx "API_IMAGE=$legacy_api" "$root/release.env"
grep -q 'pull web$' "$MOCK_CALLS"
grep -q 'up -d --no-deps --no-build --pull never web$' "$MOCK_CALLS"
! grep -Eq 'compose.mcp.yml|remove-orphans| pull (api|mcp)$' "$MOCK_CALLS"

: > "$MOCK_CALLS"
if MOCK_STATUS=500 bash "$bundle/promote.sh" promote api "$api"; then exit 1; fi
grep -Fx "API_IMAGE=$legacy_api" "$root/release.env"
bash "$bundle/promote.sh" rollback api "$legacy_api"
grep -q '127.0.0.1:5000/$' "$MOCK_CALLS"

if bash "$bundle/promote.sh" promote api 'ghcr.io/test-owner/flowdraw-api:main'; then exit 1; fi
bash "$bundle/promote.sh" promote mcp "$mcp"
grep -Fx "MCP_IMAGE=$mcp" "$root/release.env"
bash "$bundle/promote.sh" rollback mcp absent
grep -q 'stop aabbcc$' "$MOCK_CALLS"
! grep -q '^MCP_IMAGE=' "$root/release.env"
grep -Fx "WEB_IMAGE=$web" "$root/release.env"
printf 'Promotion tests passed\n'

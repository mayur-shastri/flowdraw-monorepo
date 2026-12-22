#!/usr/bin/env bash
# Emit the remote command from the release files in this checkout.
set -euo pipefail

action=${1:-}
case "$action" in deploy|rollback) ;; *) exit 2 ;; esac
tools=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)

cat <<'REMOTE'
set -eu
umask 077
stage=$(mktemp -d "${TMPDIR:-/tmp}/flowdraw-release.XXXXXX")
trap 'rm -f -- "$stage/release.sh" "$stage/compose.ghcr.yml" "$stage/redis-authority.sh" "$stage/compose.redis-authority.yml"; rmdir -- "$stage"' EXIT
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM
REMOTE

for file in release.sh compose.ghcr.yml redis-authority.sh compose.redis-authority.yml; do
    payload=$(base64 < "$tools/$file" | tr -d '\r\n')
    printf 'printf "%%s" "%s" | base64 -d > "$stage/%s"\n' "$payload" "$file"
done

if [[ "${2:-}" == --capture-result && "$action" == deploy ]]; then
    # Keep SSH successful long enough to capture the sanitized migration
    # marker. The workflow asserts the real release result.
    cat <<'REMOTE'
if bash "$stage/release.sh" deploy "$SERVICE" "$MAIN_POSITION" "${IMAGE:-}" "${APP_COMMIT:-}"; then
    printf 'FLOWDRAW_RELEASE=success\n'
else
    printf 'FLOWDRAW_RELEASE=failed\n'
fi
REMOTE
else
    printf 'bash "$stage/release.sh" %s "$SERVICE" "$MAIN_POSITION" "${IMAGE:-}" "${APP_COMMIT:-}"\n' "$action"
fi

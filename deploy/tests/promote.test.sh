#!/usr/bin/env bash
set -euo pipefail

bundle=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
root=$(mktemp -d)
mkdir "$root/bin"
cleanup() {
    rm -f -- "$root/bin/docker" "$root/bin/flock" "$root/bin/curl" "$root/bin/sleep" \
        "$root/.env" "$root/compose.yml" "$root/release.env" "$root/calls" "$root/applied" \
        "$root/before.env" "$root/failure" "$root"/release-history/*
    rmdir -- "$root/bin" "$root/release-history" "$root" 2>/dev/null || true
}
trap cleanup EXIT
touch "$root/.env" "$root/compose.yml"
export FLOWDRAW_ROOT=$root REGISTRY_OWNER=test-owner MOCK_CALLS="$root/calls"
export MOCK_APPLIED="$root/applied"
export PATH="$root/bin:$PATH"

cat > "$root/bin/docker" <<'MOCK'
#!/usr/bin/env bash
printf '%s\n' "$*" >> "$MOCK_CALLS"
case "$1 $2" in
    'inspect --format')
        if [[ "$3" == 'Actual container:'* ]]; then
            printf 'Actual container: aabbcc status=%s health=%s exit=%s image_id=sha256:verified image_ref=%s\n' \
                "${MOCK_STATE:-running}" "${MOCK_HEALTH:-unhealthy}" "${MOCK_EXIT:-0}" "${MOCK_IMAGE:?}"
        else
            printf 'sha256:verified\n'
        fi
        ;;
    'image inspect') printf 'sha256:verified\n' ;;
    'ps -q') printf 'aabbcc\n' ;;
    'compose --project-name')
        case " $* " in
            *' config --services '*) printf '%s\n' web api db redis ;;
            *' up -d '*)
                [[ "${MOCK_UP_FAIL:-0}" != 1 ]] || exit 17
                printf '%s\n' "$API_IMAGE" > "$MOCK_APPLIED"
                ;;
            *' ps --all --quiet '*)
                if [[ "${MOCK_MISSING:-0}" != 1 ]]; then printf 'aabbcc\n'; fi
                ;;
            *' ps -q '*)
                if [[ "${!#}" != "${MOCK_STOPPED:-}" || -f "$MOCK_APPLIED" ]]; then printf 'aabbcc\n'; fi
                ;;
        esac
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
if grep -Eq 'compose.mcp.yml|remove-orphans| pull (api|mcp)$' "$MOCK_CALLS"; then exit 1; fi

cp "$root/release.env" "$root/before.env"
check_failed_release() {
    local receipt
    grep -Fx "Last verified image: $legacy_api" "$root/failure"
    grep -Fx "Attempted image: $api" "$root/failure"
    grep -Fx "Manual rollback inputs: action=rollback service=api image=$legacy_api" "$root/failure"
    receipt=$(sed -n 's/^Rollback receipt: //p' "$root/failure")
    cmp "$root/before.env" "$receipt"
    cmp "$root/before.env" "$root/release.env"
    # Only the attempted candidate was applied. Restoring the previous digest requires a separate invocation.
    [[ $(grep -c ' up -d ' "$MOCK_CALLS") == 1 ]]
}

: > "$MOCK_CALLS"
rm -f "$MOCK_APPLIED"
status=0
MOCK_UP_FAIL=1 MOCK_STATE=exited MOCK_HEALTH=none MOCK_EXIT=17 MOCK_IMAGE="$api" \
    bash "$bundle/promote.sh" promote api "$api" > "$root/failure" 2>&1 || status=$?
[[ "$status" == 17 ]]
grep -Fx 'Candidate startup failed for api' "$root/failure"
grep -F "status=exited health=none exit=17 image_id=sha256:verified image_ref=$api" "$root/failure"
check_failed_release

: > "$MOCK_CALLS"
status=0
MOCK_UP_FAIL=1 MOCK_MISSING=1 bash "$bundle/promote.sh" promote api "$api" > "$root/failure" 2>&1 || status=$?
[[ "$status" == 17 ]]
grep -Fx 'Actual container: missing' "$root/failure"
check_failed_release

: > "$MOCK_CALLS"
if MOCK_STATUS=500 MOCK_IMAGE="$api" bash "$bundle/promote.sh" promote api "$api" > "$root/failure" 2>&1; then exit 1; fi
grep -Fx 'Readiness verification failed for api' "$root/failure"
grep -F "status=running health=unhealthy exit=0 image_id=sha256:verified image_ref=$api" "$root/failure"
check_failed_release

for missing in 0 1; do
    : > "$MOCK_CALLS"
    rm -f "$MOCK_APPLIED"
    MOCK_STOPPED=api MOCK_MISSING=$missing bash "$bundle/promote.sh" rollback api "$legacy_api"
    grep -q 'pull api$' "$MOCK_CALLS"
    grep -q '127.0.0.1:5000/$' "$MOCK_CALLS"
    grep -Fx "$legacy_api" "$MOCK_APPLIED"
    cmp "$root/before.env" "$root/release.env"
done

: > "$MOCK_CALLS"
rm -f "$MOCK_APPLIED"
if MOCK_STOPPED=db bash "$bundle/promote.sh" rollback api "$legacy_api"; then exit 1; fi
if grep -Eq ' pull | up -d ' "$MOCK_CALLS"; then exit 1; fi

if bash "$bundle/promote.sh" promote api 'ghcr.io/test-owner/flowdraw-api:main'; then exit 1; fi
bash "$bundle/promote.sh" promote mcp "$mcp"
grep -Fx "MCP_IMAGE=$mcp" "$root/release.env"
bash "$bundle/promote.sh" rollback mcp absent
grep -q 'stop aabbcc$' "$MOCK_CALLS"
if grep -q '^MCP_IMAGE=' "$root/release.env"; then exit 1; fi
grep -Fx "WEB_IMAGE=$web" "$root/release.env"
printf 'Promotion tests passed\n'

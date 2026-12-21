# Main deployment checklist

1. Confirm the [VPS prerequisites](CUTOVER.md), retain the verified legacy digests, and complete an isolated cutover rehearsal.
2. Configure the [GitHub Actions and GHCR settings](SECRETS.md). Protect main with PR checks and turn off legacy deployment workflows before allowing the new workflows to deploy.
3. PRs run validation only. Main pushes run the independent web, API, and MCP workflows. Each selects affected application inputs, validates them, builds and smoke-tests the image, and publishes the commit SHA tag and digest. Successful web and API publication passes the digest directly to automatic CD. MCP remains CI-only.
4. Check the deployment result, image identity and commit in `/opt/flowdraw/release.env`, and application behavior. Use the manual [rollback workflow](ROLLBACK.md) if needed.

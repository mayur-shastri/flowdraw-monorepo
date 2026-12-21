# Release configuration

- Enable GitHub Actions and allow the actions used by the repository. App workflows declare `contents: read` and `packages: write`. Protect `main` using branch and PR rules and disallow force pushes.
- Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` as repository secrets for the frontend build. They are public values embedded in the browser bundle. Set optional repository variable `BACKEND_URL` to override the default production URL.
- Create the `production` environment with deployment branches restricted to `main` and no required reviewers, wait timers, or approval rules. Add `VPS_HOST`, `VPS_USER`, `VPS_SSH_KEY`, and `VPS_HOST_FINGERPRINT` as environment secrets. Main authorizes deployment after successful CI. The previous production-enable variable is no longer used.
- Actions publishes SHA-tagged `flowdraw-web`, `flowdraw-api`, and `flowdraw-mcp` through the automatic `GITHUB_TOKEN`. Allow the publishing repository Actions write access if a package already exists. Only web and API are deployed.
- If GHCR packages are private, grant the VPS deployment identity package read access and log in as that account with a classic PAT scoped to `read:packages` via `docker login ghcr.io --password-stdin`. Public packages allow anonymous pulls. Runtime secrets remain in the existing VPS `.env`, separate from release state.

## Database migration notifications

The production environment can reuse the existing Telegram bot and chat through the `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` secrets. Only service, commit, and release and migration status are sent. Database credentials remain in the VPS Compose environment. See [database migration setup](DATABASE-MIGRATIONS.md).

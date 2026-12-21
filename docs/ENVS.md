# Environment setup

## Frontend build

Provide `VITE_BACKEND_URL`, `VITE_SUPABASE_URL`, and `VITE_SUPABASE_PUBLISHABLE_KEY` to Vite. The application embeds these public values into the static bundle. Use the same-origin production URL when deploying through Caddy. Configure Supabase OAuth redirects for each intended origin and `/auth/callback`.

## Backend and Compose

Use the app templates for separate local development. Compose takes an explicit env file based on `deploy/.env.example`. The backend requires Postgres, Redis, Supabase URL and secret key, and the browser origin in `CORS_ORIGINS`. TURN is optional. When enabled, only a logged-in diagram member can request time-limited credentials. Keep database and Supabase secrets server-side.

For a new disposable Compose environment:

```sh
docker compose --env-file deploy/.env -f deploy/compose.yml build
docker compose --env-file deploy/.env -f deploy/compose.yml up -d db redis
docker compose --env-file deploy/.env -f deploy/compose.yml run --rm --no-deps api \
  node node_modules/prisma/build/index.js migrate deploy
docker compose --env-file deploy/.env -f deploy/compose.yml up -d
```

Wait for Postgres to be healthy before running the disposable environment migration. Production runs a [guarded one-off migration job](DATABASE-MIGRATIONS.md) before the API is replaced. The legacy MCP image starts without provider credentials and the generation endpoint returns HTTP 410.

The inherited frontend-only Render descriptor retains its npm lockfile for standalone builds. The monorepo and canonical Docker builds use pnpm.

See [release configuration](SECRETS.md) for future deployment settings.

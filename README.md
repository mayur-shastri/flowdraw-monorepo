# FlowDraw monorepo

FlowDraw is a collaborative browser-based architecture editor. The workspace contains a React/Vite frontend, an Express/Postgres/Redis backend, the retired Gemini HTTP application under `apps/mcp`, and shared contracts under `packages/core`. The legacy MCP app returns HTTP 410 for generation. The assistant sidebar remains available for future development.

## Local development

Use Node 22 and pnpm 10.11.0 from the root package manifest.

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm typecheck
pnpm test
```

Copy the frontend and backend `.env.example` files to local `.env` files and configure Supabase, Postgres, and Redis. Apply migrations to your local database with `pnpm db:migrate`. Use `pnpm dev:frontend`, `pnpm dev:backend`, and `pnpm dev:mcp` to start the apps separately. The MCP app defaults to port 5001 and requires no provider credentials.

For a local Compose stack, configure `deploy/.env`, build the images, and apply migrations explicitly before starting the applications. See [environment setup](docs/ENVS.md).

## Engineering and releases

- [Architecture](docs/ARCHITECTURE.md) and [Phase 2 designs](docs/PHASE-2-DESIGNS.md)
- [Roadmap](ROADMAP.md) and [handoff](HANDOFF.md)
- [First push](docs/FIRST-PUSH.md), [cutover](docs/CUTOVER.md) and [rollback](docs/ROLLBACK.md)

# FlowDraw monorepo

One workspace for the FlowDraw system-design platform: Vite + React
frontend, Express + Socket.IO + Prisma backend, and the Gemini
diagram-generation MCP proxy — plus `@flowdraw/core`, the shared
contract package (wire types, API envelopes, env schema).

This repo was migrated from three standalone repos; each app's full
history is preserved under `apps/` (see git log). The originals are
untouched and still serve production until the cutover in
`docs/CUTOVER.md` is explicitly authorized.

## Layout

```
apps/frontend/      Vite SPA + Caddy (serves static, proxies /api paths)
apps/backend/       Express API, Socket.IO, Prisma (Postgres), TURN creds
apps/mcp/           Gemini diagram-generation proxy (unchanged behavior)
packages/core/      Shared types + API envelopes + env schema (no runtime deps)
deploy/
  compose.yml       Local-build stack (web, api, mcp, db, redis)
  compose.ghcr.yml  GHCR pull override for VPS deploys
  .env.example      Server-side env template (never commit the filled file)
  docker/           Dockerfiles (build context = repo root)
  edge/             Shared TLS edge proxy (versioned copy of the VPS file)
docs/               ENVS, SECRETS, CUTOVER, ROLLBACK, ARCHITECTURE
```

## Local development (no Docker)

Prerequisites: Node 22, `corepack enable` (pnpm 10.11.0 managed).

```bash
pnpm install
cp apps/frontend/.env.example apps/frontend/.env   # fill VITE_* locally
cp apps/backend/.env.example apps/backend/.env     # fill server vars locally
pnpm --filter @flowdraw/core build
pnpm dev:backend   # :5000 (needs DATABASE_URL + Supabase, see docs/ENVS.md)
pnpm dev:frontend  # :5173
pnpm dev:mcp       # :5001 (needs GEMINI_API_KEY)
```

Per-app checks: `pnpm --filter @flowdraw/frontend test`,
`pnpm --filter @flowdraw/flowdraw-backend test`,
`pnpm --filter @flowdraw/core typecheck`.

## Local stack (Docker)

```bash
cp deploy/.env.example deploy/.env   # fill secrets, mode 600
docker compose -f deploy/compose.yml up -d --build
```

## Production

Production deploys from `main` via per-app GitHub Actions workflows with
path-based change detection (`packages/core` changes rebuild all three).
Images go to GHCR; the VPS pulls them. Full procedure, secrets inventory,
and rollback are in `docs/`: start with `docs/CUTOVER.md` — do not deploy
from this repo until that cutover is explicitly authorized.

## Limitations / follow-ups

- The MCP server has no test suite (same as the original); CI gates on build.
- The frontend does not import `@flowdraw/core` yet (its richer local
  types stay canonical); aligning them is a follow-up, not a blocker.
- `apps/*/.github` from the originals is superseded by root `.github/`
  and will be removed once the new repo is live.

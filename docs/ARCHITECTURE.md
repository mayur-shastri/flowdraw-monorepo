# Architecture (monorepo)

```
browser ──https──▶ edge (Caddy, :80/:443, TLS)
                      │ Host: flowdraw.mayurshastri.xyz
                      ▼
              web (Caddy, 127.0.0.1:8082→:80)
              ├── /srv static SPA (Vite build, VITE_* baked by CI)
              ├── /diagrams/* /invitations/* /users/* /turn/* ─▶ api:5000
              ├── /socket.io/* ─────────────────────────────────▶ api:5000
              └── /mcp/* (strip /mcp) ──────────────────────────▶ mcp:5001
api (node, :5000): Express + Socket.IO + Prisma ─▶ db (postgres:16)
                                              ──▶ redis (pub/sub, optional)
mcp (node, :5001): Gemini diagram-generation proxy (stateless)
```

## Requests and data

- Auth: Supabase (client `sb_publishable_`, server `sb_secret_`). The API
  verifies the Bearer token per request; collab identity rides Socket.IO.
- Diagrams persist as opaque `elements`/`connections` JSON in Postgres
  (Prisma). The backend never interprets them — see `packages/core` for
  the wire contract both sides honor.
- Realtime: Socket.IO rooms per diagram; Redis adapter optional
  (single-instance works without it).
- Files: uploads roundtrip byte-identical through the API (see original
  e2e milestone); object storage is referenced by diagrams, not hosted.

## Workspace dependency graph

```
@flowdraw/frontend   (no workspace deps; aligns with core in a follow-up)
@flowdraw/backend    ──type-only──▶ @flowdraw/core
@flowdraw/mcp-server ──type-only──▶ @flowdraw/core
```

Type-only imports are erased at emit: shared types with zero runtime
coupling. `packages/core` also ships `missingEnvKeys()` for entrypoint
and CI validation (see `deploy/.env.example` parity).

## Change detection

Each app workflow triggers on its own paths plus `packages/core/**`;
a core change rebuilds and redeploys all three. PRs run tests only;
`main` pushes build, push GHCR, and SSH-deploy per app.

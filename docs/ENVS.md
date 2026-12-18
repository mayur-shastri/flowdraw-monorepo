# Environment variables

Three different planes consume env vars. Mixing them up is the most common
misconfiguration — this file is the single reference.

## 1. Build-time (baked into the frontend bundle by CI)

Set as **GitHub Actions secrets**, passed as Docker build args. The static
bundle cannot read server env at runtime, so these NEVER come from
`deploy/.env`.

| Key | Required | Notes |
|---|---|---|
| `VITE_BACKEND_URL` | yes | Same-origin in prod (Caddy proxies `/diagrams`, `/socket.io`, …). CI default: `https://flowdraw.mayurshastri.xyz` |
| `VITE_SUPABASE_URL` | yes | Supabase project URL |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | yes | `sb_publishable_…` client key |
| `VITE_MCP_BACKEND_URL` | no | Same-origin MCP proxy: `https://<domain>/mcp`. Empty disables AI generation |

Local dev: copy `apps/frontend/.env.example` to `apps/frontend/.env`.

## 2. Server runtime (VPS `deploy/.env`, mode 600)

Read by `deploy/compose.yml`. Template: `deploy/.env.example`.

| Key | Required | Notes |
|---|---|---|
| `SITE_ADDRESS` | no | Keep `http://…`: the edge terminates TLS, app Caddy serves plain HTTP |
| `CORS_ORIGINS` | yes | Exact `https://` origin(s), comma-separated. No stale default — unset means blocked |
| `DB_PASSWORD` | yes | `openssl rand -hex 24`; URL-safe (hex) |
| `SUPABASE_URL` | yes | Supabase project URL |
| `SUPABASE_SECRET_KEY` | yes | `sb_secret_…`; server-side only, never baked into images |
| `TURN_SECRET` / `TURN_URL` | no | Empty = STUN-only collab |
| `GEMINI_API_KEY` | yes | MCP proxy only; server-side only |

## 3. CI / deploy plumbing (GitHub repo settings)

See `docs/SECRETS.md` for the full inventory (`VPS_*`, `VITE_*`,
`BACKEND_URL`/`SITE_URL` variables). `VPS_COMPOSE_DIR` points at the
server checkout of **this** repo (e.g. `/opt/flowdraw-monorepo`).

# GitHub secrets & variables inventory (new monorepo repository)

Create these under Settings → Secrets and variables → Actions. Values
marked "copy" already exist on the current production setup — copy the
values, do not regenerate (regenerating invalidates the live deployment
before cutover).

## Secrets (Actions → Secrets)

| Name | Scope | Source |
|---|---|---|
| `VPS_HOST` | all deploy jobs | copy: current VPS IP |
| `VPS_USER` | all deploy jobs | copy: current deploy user |
| `VPS_SSH_KEY` | all deploy jobs | copy: dedicated CI private key (public half already on the VPS) |
| `VPS_COMPOSE_DIR` | all deploy jobs | NEW: server checkout path of this repo, e.g. `/opt/flowdraw-monorepo` |
| `VITE_SUPABASE_URL` | frontend | copy: current frontend secret |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | frontend | copy: current frontend secret |

`GITHUB_TOKEN` (automatic) handles GHCR login — no manual token needed.

## Variables (Actions → Variables)

| Name | Default | Notes |
|---|---|---|
| `BACKEND_URL` | `https://flowdraw.mayurshastri.xyz` | Baked as `VITE_BACKEND_URL` |
| `SITE_URL` | `https://flowdraw.mayurshastri.xyz` | Frontend smoke-check target |
| `VITE_MCP_BACKEND_URL` | (empty) | Set to `https://<domain>/mcp` to enable AI generation via the same-origin MCP proxy |

## GHCR package visibility

After the first CI push, each new package (`flowdraw-frontend`,
`flowdraw-backend`, `flowdraw-mcp`) under the new owner starts
**private**: Profile → Packages → each package → Package settings →
Change visibility → Public. Otherwise VPS pulls fail with
`error from registry: unauthorized`.

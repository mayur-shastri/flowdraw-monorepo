# FlowDraw architecture

## Current implementation

The frontend is a React and Vite SPA served by application Caddy. Shared edge Caddy terminates TLS. The app Caddy proxies diagram, invitation, user, TURN, and Socket.IO traffic. The frontend Caddy config responds with HTTP 410 for retired generation without an MCP upstream. Express uses Supabase bearer tokens and Postgres stores users, permissions, invitations, and opaque diagram snapshots. Owners and editors explicitly save snapshots. Readers can participate in presence and receive diagram edits.

The backend authenticates Socket.IO sessions and serializes typed mutation batches per diagram. Redis holds the authoritative live document and revision. PostgreSQL holds the last explicit Save, and IndexedDB keeps browser-local recovery.

`@flowdraw/core` contains shared wire contracts and environment key definitions. The frontend has the richer canvas model and legacy normalization. The retired Gemini application still builds and serves a health response. Its generation route responds with HTTP 410, and it carries no inference credentials or active provider connection.

### Browser API routes

The legacy and monorepo app Caddy configurations both forward these prefixes with the original paths intact. The frontend image uses Caddy. CI probes the same methods and paths through the frontend image and directly against Express.

| Prefix | Active paths |
| --- | --- |
| `/diagrams` | GET `/get-diagrams`, `/get-collaborations`, `/get/:id`; POST `/create`; PATCH `/:id/update` |
| `/invitations` | GET `/count`, `/all-user-invitations`, `/filter-user-invitations`; POST `/invite`; PATCH `/update-invitation-status` |
| `/users` | POST `/create` |
| `/turn` | GET `/get-credentials` |
| `/socket.io/` | Engine.IO signaling transport |

The monorepo also proxies `GET /health/ready` for readiness checks. OAuth login uses Supabase directly and returns to the SPA at `/auth/callback`. Invitation creation requires a diagram owner and a recipient with an existing FlowDraw account. Its JSON `404` for an unregistered recipient is separate from route registration.

## Planned architecture

See [Phase 2C](PHASE-2C.md) for authority, recovery, and deployment boundaries.

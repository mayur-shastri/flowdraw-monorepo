# FlowDraw architecture

## Current implementation

The frontend is a React and Vite SPA served by application Caddy. Shared edge Caddy terminates TLS. The app Caddy proxies diagram, invitation, user, TURN, and Socket.IO traffic. The frontend Caddy config responds with HTTP 410 for retired generation without an MCP upstream. Express uses Supabase bearer tokens and Postgres stores users, permissions, invitations, and opaque diagram snapshots. Owners and editors explicitly save snapshots. Readers can participate in presence and receive diagram edits.

Socket.IO authenticates diagram membership and brokers WebRTC signaling. Redis is required for signaling room metadata. Browsers exchange diagram and cursor updates over WebRTC. The backend enforces stored access grants on reads and durable saves. Browser snapshots and peer updates can still conflict until the server-authoritative migration.

`@flowdraw/core` contains shared wire contracts and environment key definitions. The frontend has the richer canvas model and legacy normalization. The retired Gemini application still builds and serves a health response. Its generation route responds with HTTP 410, and it carries no inference credentials or active provider connection.

## Planned architecture

Phase 2B consolidates diagram types, validation, and operations. Phase 2C moves authoritative live state and revisions into Redis and replaces the WebRTC mesh with Socket.IO mutation acknowledgments. Postgres remains the explicit Save destination. IndexedDB will preserve local recovery copies. See [Phase 2 designs](PHASE-2-DESIGNS.md).

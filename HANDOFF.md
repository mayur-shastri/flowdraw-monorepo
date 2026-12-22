# Phase 2C handoff

The local branch `phase-2c/authoritative-collaboration` starts from `ef36db4`.
Socket.IO now carries authoritative diagram edits through the backend coordinator.
Redis owns live revisions. Explicit Save persists the current accepted revision.
See [Phase 2C](docs/PHASE-2C.md) for runtime boundaries and [cutover](docs/PHASE-2C-CUTOVER.md)
for the separately reviewed Redis migration and rollback floor. Local Docker, migration, Chrome collaboration, restart, and rollback simulation passed. Hosted verification remains a cutover task.

---

# Phase 2B.1 handoff

The branch `phase-2b1/unified-mutation-engine` starts at `2f38691`.
Committed editor content now passes through the shared domain. Ordinary
gesture previews stay local, and editor undo/redo uses scoped receipts.
Explicit Save, the existing snapshot format, and the WebRTC transport
remain in use.

See [Phase 2B.1](docs/PHASE-2B1.md) for coverage, performance, and the
Phase 2C boundary. Keep Phase 2C and agent work separately scoped.

---

# Phase 2B handoff

The dedicated branch `phase-2b/shared-diagram-domain` starts at `5b97f74`,
the integrated Phase 2A.1 product foundation. The shared package now owns
the diagram model, compatible codecs, component catalog, validated batches
and derived inspection. PostgreSQL still stores the existing JSON arrays
on explicit Save. The browser continues to use the existing WebRTC transport.

See [Phase 2B](docs/PHASE-2B.md) for boundaries, fixtures, and the review
and rollout gates. Work on authoritative collaboration and the agent remains
pending separate approval. Main deploys automatically after CI.

---

# Phase 2A handoff

The production branch was pushed through `d9c0701` with saved drawing reload and invitation fixes. Phase 2A.1 work is on `phase-2a1/product-foundation`. See [the product foundation handoff](docs/PHASE-2A1.md) for implementation, the hosted authentication release gate and additive migration ordering.

The monorepo remains independent and local. The Phase 1 audit and Phase 2A implementation were accepted. The VPS release tool uses the existing configuration-only deployment and records verified images and commits separately from server secrets. Phase 2A incorporates the legacy cached-diagram fix, secures diagram reads, writes, invitations, signaling and TURN, and retires the public Gemini endpoint. The assistant shell and historical generator source remain available for future development.

Run `pnpm install --frozen-lockfile`, `pnpm build`, `pnpm typecheck` and `pnpm test` with Node 22. CI defines isolated Docker runtime checks and digest publication. Main now authorizes automatic web and API deployment after successful CI. Each run sends the release tooling from its checkout over SSH. See [first push](docs/FIRST-PUSH.md), [cutover](docs/CUTOVER.md), [rollback](docs/ROLLBACK.md), and [Phase 2 designs](docs/PHASE-2-DESIGNS.md).

## Verification

- A fresh workspace snapshot with no pre-existing app dependencies installed from the frozen lockfile on Windows using Node 22.24.0 and pnpm 10.11.0. The filtered backend build built core first. Workspace build, strict type check, and test commands passed in that snapshot.
- The release workflows define Linux image builds and isolated smoke checks. Docker was unavailable locally. Supabase, Postgres, Redis and browser end-to-end staging behavior still needs to be verified with the candidate images and the approved environment. HTTP and signaling regressions use isolated sockets and dependency doubles.
- The root lockfile is authoritative for the monorepo. The frontend npm lockfile remains solely for the inherited standalone Render configuration. Its production use is an inventory item for Phase 2D.

## Remaining work

Known debt includes last-write-wins durable snapshots, old cached state, WebRTC peer dependence, and the divergence between portable wire types and the frontend model. Phase 2B begins with compatible serialization and extracted domain operations. Phase 2C replaces WebRTC mutation visibility and reconciles Redis and IndexedDB recovery. Verify the intended deployment target, legacy release jobs, and artifact access during Phase 2D.

# Phase 2C server-authoritative collaboration

## Boundaries

`@flowdraw/core/diagram` owns pure transitions, scoped reversal, patch application and conservative dependency analysis. The backend `MutationCoordinator` accepts an authenticated application user ID, document ID, stream and command. It has no Socket.IO, HTTP, Prisma or Redis imports. Its injected state store, repository and event callback are the integration points for future agent and MCP adapters. Access checks and per-diagram ordering belong to this layer. A future fenced lease can be asserted in the coordinator's commit path without changing the diagram document.

The editor projects serialized operations over its acknowledged document. Pointer previews remain local and use the gesture's starting document. There is one in-flight operation per tab and diagram. A queued operation carries its original generation, revision token and known optimistic predecessors. The server accepts an old base only for operations with bounded core dependencies, and checks server-observed writes before accepting predecessor credit. Collision-aware placement, connector topology changes, deletion, ordering and other ambiguous structural edits require the exact base, or a verified contiguous sequence of local projected predecessors. A regular shape creation can proceed independently of unrelated creation. Frame translation includes the frame, descendants and membership dependencies.

Socket.IO carries scoped committed patches and separate throttled cursor and online events. Every five seconds connected tabs probe a small Redis revision header to detect a missing final event. This probe does not fetch the live document in the healthy path. Initial joins and gaps use full snapshots, and clients buffer bounded incoming events during join. Account identity comes from the verified Supabase session. Membership and role are checked for joins, probes, mutation and Save. Workspace removal ejects the affected sockets in diagram order. Viewer presence can continue without a write stream.

## Persistence and limits

Redis uses a versioned key per diagram. The atomic script compares a separate commit stamp and writes the serialized document, live revisions, tracked dependencies, retry receipts and scoped history in one HSET. There is no live-document TTL. Legacy diagram decoding and unsupported-record safeguards remain in place. PostgreSQL stores the existing arrays and nullable save metadata. Saves serialize per diagram, capture an immutable accepted revision, and allow edits during the database write. The legacy snapshot PATCH returns HTTP 410 for authenticated requests. Dashboard previews and duplication still use the explicitly saved copy.

- Live documents up to 4 MiB can be edited. Socket.IO frames are capped at 600 KiB and mutation envelopes at 512 KiB and 1,000 operations.
- There are up to 24 write streams per document. Streams expire after 12 hours without a processed command. Expired entries are cleaned on new editor joins. Receipts keep the last 32 outcomes and verify the request identity. Sequence numbers prevent replay after receipt eviction. If the outcome is uncertain, the client must resynchronize before retrying.
- A stream's undo/redo retains up to 50 changes and 256 KiB of combined serialized history, including scoped prior versions. A single oversized action can commit without a retained undo receipt. Undo and redo change the server document and reject stale dependencies. Ordering-sensitive undo is conservative because scoped receipts retain array positions.
- Keep 256 revision tokens for lineage verification and up to 50,000 retired entity IDs per live generation. If a base or retry witness falls outside retention, keep the browser work for review. Live state survives last disconnect. There is no automatic memory eviction or cleanup of saved diagrams. Set capacity and alerting before production activation.
- AOF `everysec` can lose the most recent acknowledged writes, as can restoration from an older backup. PostgreSQL is durable at explicit Save. If Redis is unavailable, live writes and Save fail closed. If a live key is lost or provably behind the PostgreSQL checkpoint, the service initializes a new generation from the saved snapshot. Browser copies are never elected as authoritative.

IndexedDB keeps the last acknowledged copy, pending envelopes and held edits per account, diagram and browser tab. Acknowledgement loss retries the same envelope. Unprovable lineage and rejected work have an explicit export path. Exports contain the last known base and pending commands for review, with any old pre-upgrade browser snapshot separately included. They are recovery bundles. A conflicting edit requires reauthoring or selective import after review. No automatic client-snapshot promotion or semantic conflict merge is provided.

## Verification commands

Use Node 22 and the root pnpm version. Run `pnpm install --frozen-lockfile`, `pnpm build`, `pnpm typecheck`, and `pnpm test`. Use `bash deploy/tests/release.test.sh` for the release simulation. The disposable Docker fixture stack and browser regression are described in [Phase 2C cutover](PHASE-2C-CUTOVER.md). Run the headless throughput, serialization, dependency timing and retention measurement against that stack's Redis from the workspace root.

```sh
FLOWDRAW_TEST_REDIS=redis://127.0.0.1:56379 pnpm --filter @flowdraw/backend exec node tests/measure-collaboration.cjs
```

Phase 2C remains single-process. There is no cross-backend queue or pub/sub adapter, distributed undo, agent lease, or automatic Postgres snapshot write. Redis restores require the operational recovery procedure in the cutover runbook.
## Local verification and measurements

Node 22.24.0 and pnpm 10.11.0 passed frozen install, workspace builds, strict type checks and 180 automated tests. Both production Docker images built locally. The disposable PostgreSQL integration passed initialization, upgrade with preservation of the existing diagram and memberships, backup restoration, forbidden schema changes, failed migration preservation, concurrency checks and repeated runs without pending migrations. The release simulation passed startup failure, saved-state consistency, compatibility fencing and first-release recovery. Chrome tested the existing editor gestures, compound import, scoped history, fake-owner/editor/viewer sessions, live updates, a dropped final event, a delayed and lost acknowledgement with reconnect, a second owner tab, active membership revocation and explicit Save followed by reload. A real Redis and API container restart retained an acknowledged unsaved revision and left the PostgreSQL saved revision unchanged.

The following measurements use the three-tier fixture and a synthetic copy with 2,000 extra shapes, with a Linux loopback connection to Redis AOF. Each latency measurement uses 50 samples after warm-up. The server measurement includes Redis but uses a repository fixture. The local gesture measurement includes 30 preview updates and one shared batch, without paint, IndexedDB I/O or WAN traffic.

| Measurement | 12 elements | 2,012 elements |
| --- | ---: | ---: |
| Local 30-event gesture p50 / p95 | 0.20 / 0.39 ms | 11.66 / 13.34 ms |
| Coordinator p50 / p95 | 2.11 / 3.92 ms | 18.85 / 27.46 ms |
| Dependency analysis p50 / p95 | 0.01 / 0.02 ms | 0.39 / 0.67 ms |
| JSON encode and decode p50 / p95 | 0.74 / 1.07 ms | 6.26 / 7.69 ms |
| Redis key allocation including history | 65,992 bytes | 786,896 bytes |
| Four independent diagrams | 608 batches/s | 53 batches/s |

A representative move sent a 577-byte patch in both sizes. One full stream retained 8,673 bytes of serialized retry receipts and 46,052 bytes of serialized history. A separate one-element probe through Socket.IO, Caddy, Prisma authorization and Redis measured 6.56 ms median and 8.46 ms p95 acknowledgement latency on localhost. Phase 2B.1 reported 0.21 and 11.18 ms median local work at these sizes, with a separate run and harness. The two measurements indicate comparable local gesture costs. Whole-state encoding and storage still grow with document size, and concurrent throughput drops materially at 2,012 elements. The V1 implementation keeps the single-key commit and small incremental broadcasts. Capacity and production concurrency need monitoring after activation.

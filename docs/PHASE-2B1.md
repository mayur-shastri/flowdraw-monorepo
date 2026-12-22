# Phase 2B.1 unified diagram mutations

The editor uses the same deterministic core engine as headless consumers. It
dispatches typed batches through `useDiagramHistory`. The handler applies
and validates a batch against the latest committed document, stamps accepted
records for legacy WebRTC, writes recovery state, then updates local history.
IDs for new entities are supplied by the caller. Duplication and import
allocate IDs deterministically from a caller-supplied prefix.

## Operation coverage

| Action | Committed domain path |
| --- | --- |
| Shapes, lines, text, pencil strokes and empty frames | `primitive.create`. Pencil input is bounded at 8,192 finite points. Text waits for confirmation. |
| Technology placement, replacement, properties and semantic metadata | `component.create`, `component.replaceTechnology`, `component.setProperties`, `element.setSemantics`. Replacement and semantic metadata are headless contracts. |
| Drag, keyboard move, inspector bounds and nested frame movement | `elements.translate`, `element.bounds`, and the existing `element.move` for relative placement. |
| Handle resize, line endpoints, relative or pivot rotation, scaling and matching | `element.resizeHandle`, `line.endpoint`, `elements.rotate`, `element.rotateBy`, `element.resize`, `element.scaleBy` and `element.matchDimensions`. |
| Labels, frame titles, stroke, fill, opacity and typography | `element.rename` and `element.style`. Text-dialog confirmation combines formatting and content. Inspector label and opacity drafts commit at explicit boundaries. |
| Connector creation, snapping, detach/reconnect, deletion, routing and waypoints | `connection.create`, `connection.reconnect`, `connection.remove`, and `connector.presentation`. |
| Grouping, frame membership, alignment, distribution and layer order | `frame.group`, `frame.setMembers`, `elements.align`, `elements.distribute`, and `elements.order`. |
| Duplication and import | `elements.duplicate` and `document.import` validate the whole change. Unsupported import payloads still fail explicitly. |
| Delete and erase | `deleteSelectionOperations` builds the explicit deletion batch. |
| Undo and redo | `applyDiagramChange` applies reversible receipts from successful batches. |
| Insert into an existing relationship | `insertBetween` composes the same domain operations. |

Pointer capture data, geometry previews, drawing drafts, eraser marks,
selection, and pan/zoom remain transient. Shared preview math omits
whole-document validation and serialization. Committed WebRTC snapshots
and explicit Save never include those previews. The existing WebRTC
presence path still carries provisional drawing and cursor information.
Hydration, recovery, and received WebRTC state enter via the named receive
adapters. Diagram title updates retain the authorized metadata endpoint.
Creating, duplicating, or deleting a dashboard document is a workspace
lifecycle action. The retired AI dialog has no direct writer into the
editor.

## Reversal and Phase 2C

History stores bounded before/after receipts keyed by affected element and
connection IDs. Reordered records also capture positions. Reversal checks the
receipt's expected content, restores only those records and positions, and
validates the resulting document. Failed and cancelled operations leave the
history and committed document unchanged. The editor gives restored records
fresh WebRTC versions and preserves tombstones for records removed by undo.
The receipt and its functions require no browser state. They are not part of
the persisted diagram or a remote authorization contract.

Phase 2C should associate receipts with accepted operation IDs and revisions,
validate compensation against the authoritative base, and define how to
handle concurrent changes to the same entities and their ordering. Its
responsibilities include deduplication, acknowledgements, room authorization,
recovery, and explicit Save of an accepted revision. Local ordering and the
known WebRTC offer/ICE race retain their existing transport limitations.

The stored diagram still uses the existing title and JSON arrays. Existing
primitive IDs, optional semantic fields, and opaque-record protections keep
their Phase 2B compatibility rules. There is no migration or storage protocol
change.

## Local performance comparison

A Node 22 comparison of 50 measured drags with 30 pointer updates used the
three-tier architecture fixture and a copy with 2,000 extra shapes. It
measured geometry, validation, history work and JSON serialization without
browser paint or localStorage I/O. Baseline behavior was reproduced from
the Phase 2B editor setter.

| Scenario | Median total before | Median total after | Median release after |
| --- | --- | --- | --- |
| 12 elements | 1.12 ms | 0.21 ms | 0.12 ms |
| 2,012 elements | 92.17 ms | 11.18 ms | 5.26 ms |

The old path serialized 30 times per drag. The new path serialized once.
The 50-entry large-diagram history retained 100,600 snapshot array slots
before and 50 scoped record entries after. These are retained references
and entries, rather than measured heap bytes. Work shifts to release, and
the larger result does not include canvas painting or real browser storage
latency.

## Verification

The frozen install, workspace builds, strict type checks, and 176 automated
tests passed on Node 22.24.0 and pnpm 10.11.0. The core suite includes a
headless architecture workflow that duplicates a subsystem, inserts a queue,
groups and styles nodes, reverses and reapplies the edit, and verifies
serialization and input immutability.

Run `node apps/frontend/tests/editor-mutations.browser.cjs` after building
core. The script accepts an installed Playwright module through
`FLOWDRAW_PLAYWRIGHT_MODULE` and an optional Chrome executable through
`FLOWDRAW_CHROME`. It runs against a synthetic localhost API and checks
gestures, inspector edits, text confirmation and cancellation, frame
creation, import, duplication, history, and browser/Node operation parity.

The production web and API images built and passed a local smoke test with
PostgreSQL, Redis, Caddy, and synthetic authentication. It covered legacy
reload, browser-cache recovery, invitations, same-host WebRTC
drawing delivery, explicit Save and reopen, and saves through the old and
new codecs. Viewer and malformed writes were rejected. Cross-network TURN
and hosted authentication were outside the local rehearsal.

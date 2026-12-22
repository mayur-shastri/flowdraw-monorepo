# Phase 2B shared diagram domain

## Contracts and boundaries

The shared entry is `@flowdraw/core/diagram`. It provides the canonical
`DiagramDocument`, legacy codec, declarative catalog, geometry and graph
operations, batch validation, and semantic inspection. The package has no
browser, network, database, agent, or model dependency. The API uses the
same runtime via the package root. Node 22 verifies both ESM and CommonJS
imports. The frontend bundles core through Vite. Node images copy the
built package into the runtime workspace.

The canonical document represents the title, ordered elements, connections,
and optional explicit semantic fields. A connection owns endpoint identity.
An arrow owns path intent, including pinned waypoints and anchors.
Frame membership is explicit. New writes use one direct parent and permit
nested frames. The editor keeps interaction state in React. Legacy selection,
back references, versions, and tombstones can still appear in compatibility
data. Domain operations allocate neither server revisions nor WebRTC versions.

PostgreSQL continues to store title and the two legacy JSON arrays. Existing
IDs and artwork variants survive. Unknown primitives render as opaque
placeholders and are encoded from their original data. A merge import
rejects an unsupported primitive with an explanation because its embedded
IDs cannot be safely remapped. Records without a usable ID are flagged and
protected against an explicit save that would drop them. Reopen the file
with a compatible reader or repair the source deliberately. A legacy save
uses the existing auth and owner/editor policy, rejects newly introduced
integrity issues, and checks the stored timestamp from validation through the
write. Phase 2C still needs authoritative live revisions.

## Register a component

Add one definition to `packages/core/src/domain/catalog.ts`, with a stable
ID and descriptive fields. For example, an entry could use `clickhouse`,
name `ClickHouse`, category `database`, description
`Column-oriented analytical database`, and capability tags `olap` and
`columnar-storage`. Add optional typed instance properties when needed.
A definition can name an SVG in the existing frontend library. Entries
without an artwork key use the existing generic component glyph.
Use `technologyId` for an artwork variant of a canonical technology.
The catalog drives picker discovery, domain validation, and the projection.
A new primitive still requires a domain contract, geometry rules and a
frontend renderer. Manual edits do not infer semantics from display text.

## Operations and read model

- Geometry helpers cover bounds, anchors, endpoint patches, movement
  including frame descendants, sizing, alignment, ordering, and import or
  duplication remapping. Canvas routing and rendering caches stay local.
- Entity operations create components, rename, replace technology, update
  properties or semantics, move to or relative to another component,
  resize, scale, rotate by degrees, match dimensions, connect, reconnect,
  disconnect, assign relationship semantics, and delete with a policy.
- Composite operations cover group, align, distribute, atomic batches and
  insertion between the endpoints of an existing relationship. Insertion
  requests an explicit mapping when the original edge has authored meaning.
- The engine reports structured failures and the affected IDs on success.
  IDs are supplied by the caller. Geometry and graph transitions have no
  I/O or clock dependence. Imported legacy integrity issues remain readable
  and may be repaired without accepting new issues.
- The editor uses shared batches for arrangement, grouping, and deletion.
  Live drawing and transform previews use the reusable low-level helpers.
  Local history still groups pointer gestures and final batches. No new
  editing control is exposed for responsibility or relationship metadata.
- `inspectDiagram` supports all, selection, neighbors, bounded subgraph,
  and frame scopes. It reports topology, display names, catalog identity,
  categories, explicit facts, and containment. `inspectEntity` can include
  geometry, style, and routing details when requested. The semantic view
  is derived from the supplied document. Consumers can get catalog details
  independently using `componentCatalog`.

## Rollout and next phases

Ship compatible readers before enabling any writer that uses a new persisted
primitive or incompatible format. Keep the current snapshot envelope and
storage layout. The compatibility release is the candidate writable rollback
floor. Rehearse the deployed image pair and confirm the floor before enabling
future incompatible writes. Existing clients can continue to work with the
compatible JSON format. Unsupported records remain protected in the new
server. There is no schema migration in Phase 2B.

Phase 2C must define authoritative operation transport, revisions, idempotent
retries, supported capabilities, conflict handling, durable Save and browser
recovery. Phase 3 can consume the catalog, inspection and private-document
operations directly. Tool registration, assignment lifecycle and memory all
belong outside core. Full auto-layout and the plugin system remain deferred.

## Reproduce verification

Use Node 22 and run the frozen root install, build, type check and test
commands. `pnpm --filter @flowdraw/core test` runs the shared runtime and
headless checks. The latter loads the three-tier AWS fixture, inspects the
orders relationship, applies an insertion to an isolated copy, and verifies
the resulting stored shape and derived view after reload. Other test cases
cover registered test-only technology, immutable execution, compatibility
guards, containment, and semantics across visual edits.

### Local verification

Node 22.24.0 and pnpm 10.11.0 passed a frozen workspace install, build,
type check and 172 tests. The isolated WSL Docker rehearsal built and ran
both application images with PostgreSQL 16, Redis 7, Caddy, and a synthetic
identity provider. The database upgraded from the historical migration
chain with existing drawing data preserved. No Phase 2B migration was
required. Both ESM and CommonJS resolved core inside the API image.

Local smoke checks covered explicit Save and reload with both the prior
codec and the new codec, malformed and unauthorized writes, invitations,
dashboard reopen, timeout recovery, and delivery of an unsaved rectangle
over WebRTC between two local Chrome sessions. The old concurrent
offer/ICE race reproduced in historical versions and the current branch.
Cross-network TURN and hosted auth were outside this local rehearsal.

The writable compatibility contract was verified locally for diagrams
using the current JSON format. Production image combinations and an
operational rollback rehearsal remain release work before activating
an incompatible persisted feature.

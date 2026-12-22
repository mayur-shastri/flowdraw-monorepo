# FlowDraw as a system-design platform — architecture notes

## Phase 1 audit (what was found)

- **Canvas**: immediate-mode `<canvas>` rendering (`useDrawOnCanvas` +
  `hooks/useRender/*`), world transform (pan/scale), per-type renderers.
  Creation preview uses a **duplicated** renderer (`utils/renderElements.tsx`)
  that can diverge from committed rendering — known tech debt, kept intact.
- **Connectors**: `Connection` (relationship) + `ArrowElement` (geometry)
  split, with a stable orthogonal router (Slices 1–4) now extended with
  pinned waypoints, curved/straight modes, dash, bidirectional heads, and
  labels. Endpoint drag detaches on grab and reattaches on commit; Escape
  restores the backup.
- **State**: committed editing uses shared operations and scoped authoritative history.
  Gesture previews remain local until completion. Explicit Save stores the accepted state.
- **Collab**: Socket.IO revisions and sparse patches, optimistic editing, and IndexedDB recovery. See [Phase 2C](../../../docs/PHASE-2C.md).
- **Assistant**: the existing assistant panel remains available for future agent work. The legacy Gemini generator is retired.
- **Checks**: the root workspace runs strict frontend type checking, Vitest and Vite builds with Node 22 and pnpm.

## What changed (this task)

- **Types** (`types/index.ts`): `IconElement` (`icon` stable id, `text`
  caption, optional `meta` for future machine-readable annotations),
  `FrameElement` (`text` title, `children` ids); connector extras on
  `ArrowElement` (`routing: orthogonal|straight|curved`, `startArrow`,
  `lineStyle`) and `lineStyle` on `LineElement`. All optional/additive —
  old documents load unchanged.
- **Ops engine** (`utils/diagramOps.ts`, pure, tested): align, distribute,
  z-order, duplicate (relationship-preserving id remap), frames
  (wrap/move-with-descendants), aspect-preserving resize, snap-to-edge/center
  with guide emission, and JSON import id-remap. Deliberately React-free so
  future agent tooling can call the same functions.
- **Rendering**: `renderIcon` (cached glyph images, aspect-fit, caption),
  `renderFrame` (dashed boundary + title tab), arrow labels on the path
  midpoint, curved smoothing, dash, start arrowheads. All four render
  switches (canvas, preview, dashboard, AI preview) handle the new types and
  skip double-painted captions.
- **Editor**: component sidebar (search/aliases/categories/recents,
  drag-drop + click-to-place), snap guides + dot grid, context menu,
  shortcuts (Ctrl+D/Ctrl+A/Ctrl+Shift+Z/arrows), containers wrapping
  selections, fit-to-content, property-panel arrangement controls, SVG/PNG/
  JSON export + JSON import.
- **Validation**: 5 representative diagrams under `src/fixtures/*.json`
  with a 21-assertion suite (id uniqueness, reference resolution, routing,
  icon registry, SVG export). Total suite: 119 tests green.

## Schema & compatibility rules going forward

- Element ids are stable; connector `startElementId`/`endElementId` are the
  source of truth, geometry is derived. Never persist router memory.
- `IconElement.icon` ids are append-only; `meta` is the designated slot for
  future semantic annotations (service names, ports, owners).
- `FrameElement.children` are explicit references; dangling ids are tolerated
  (delete paths clean them, loaders must too).
- Unknown element `type` values must render as placeholders, never throw.

## Recommendations for the agent/semantic-graph work (Phase 6)

1. Build the semantic graph as a **derived projection** over
   elements+connections (icons → nodes typed by `icon` id, frames → groups,
   connectors → edges with `lineStyle`/labels as edge attributes) rather than
   a parallel store; keep it recomputable from the document.
2. Use `IconElement.meta` for agent-owned fields (stable keys, JSON values).
3. Give connectors stable ids (they already have them) and treat undo
   snapshots as the operation log until a real op log exists.
4. Coalesce drag history first — per-tick snapshots will otherwise flood any
   agent observation of the undo stack.
5. The pure `diagramOps` + `exportSvg` + router modules are the right seam
   for tool calls (no React needed). Keep domain logic out of components.

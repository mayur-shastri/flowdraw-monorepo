import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { componentCatalog, decodeDiagram, encodeDiagram, parseSnapshotWrite, preservesUnsupportedRecords } from "@flowdraw/core/diagram";

test("ESM and CommonJS load the built diagram runtime", () => {
  const require = createRequire(import.meta.url);
  assert.equal(require("@flowdraw/core").parseSnapshotWrite, parseSnapshotWrite);
  assert.equal(require("@flowdraw/core/diagram").componentCatalog, componentCatalog);
});

test("legacy decoding preserves unknown primitives and extends known records", () => {
  const unknown = { id: "opaque", type: "future-widget", payload: { other: [1, "two"] } };
  const legacy = { id: "db", type: "icon", icon: "postgresql", meta: { team: "orders" } };
  const { document, diagnostics } = decodeDiagram({ title: "Example", elements: [unknown, legacy], connections: null });
  assert.deepEqual(diagnostics, []);
  assert.equal(document.elements[0].type, "opaque");
  const serialized = encodeDiagram(document);
  assert.deepEqual(serialized.elements[0], unknown);
  assert.deepEqual(serialized.elements[1].meta, legacy.meta);
  assert.equal(preservesUnsupportedRecords([unknown], [], [], []), false);
  assert.equal(preservesUnsupportedRecords([unknown], [], [unknown], []), true);
  assert.equal(preservesUnsupportedRecords([unknown], [], [{ ...unknown, payload: {} }], []), false);
});

test("snapshot ingress rejects arbitrary non-JSON values and invalid array entries", () => {
  assert.equal(parseSnapshotWrite({updatedTitle: "x", updatedElements: [null], updatedConnections: []}), null);
  assert.equal(parseSnapshotWrite({updatedTitle: "x", updatedElements: [{id: "x", type: "rectangle", x: Infinity}], updatedConnections: []}), null);
});

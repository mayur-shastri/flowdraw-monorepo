import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { applyBatch, componentDefinitions, createComponentCatalog, decodeDiagram, encodeDiagram,
  inspectDiagram, inspectEntity, insertBetween, validateDocument } from "@flowdraw/core/diagram";

test("a test-only component definition is propagated across operations, codecs, catalog and projection", () => {
  const catalog = createComponentCatalog([...componentDefinitions, {
    id: "fixture-analytics", name: "Fixture Analytics", category: "database", aliases: ["fixture olap"],
    description: "Fixture-only analytical database", capabilities: ["columnar-storage"],
    properties: { shards: { type: "number", required: true } },
  }]);
  assert.equal(catalog.search("fixture olap")[0].id, "fixture-analytics");
  assert.equal(catalog.search("columnar-storage")[0].id, "fixture-analytics");
  const base = decodeDiagram({ title: "Test" }).document;
  const component = { id: "fixture-db", technology: "fixture-analytics", properties: { shards: 2, extension: { retain: true } },
    placement: { kind: "absolute", point: { x: 20, y: 25 } } };
  const result = applyBatch(base, [{ kind: "component.create", component }], catalog);
  assert.equal(result.ok, true);
  const reloaded = decodeDiagram(JSON.parse(JSON.stringify(encodeDiagram(result.document)))).document;
  assert.deepEqual(validateDocument(reloaded, catalog), []);
  const view = inspectDiagram(reloaded, { catalog }).nodes[0];
  assert.equal(view.category, "database");
  assert.equal(view.technology, "fixture-analytics");
  assert.deepEqual(view.properties, component.properties);
  const invalid = applyBatch(base, [{ kind: "component.create", component: {
    ...component, properties: { shards: "two" },
  } }], catalog);
  assert.equal(invalid.ok, false);
  assert.equal(invalid.errors[0].path, "properties.shards");
});

test("headless private copy modifies a representative authored diagram and reloads consistently", async () => {
  const raw = JSON.parse(await readFile(new URL("../../../apps/frontend/src/fixtures/three-tier-aws.json", import.meta.url), "utf8"));
  const { document: original, diagnostics } = decodeDiagram(raw);
  assert.deepEqual(diagnostics, []);
  const snapshot = structuredClone(original);
  const view = inspectDiagram(original, { scope: { kind: "neighbors", id: "orders" },
    selection: [{ kind: "element", id: "orders" }] });
  const edge = view.relationships.find(edge => edge.from === "orders" && edge.to === "odb");
  assert.ok(edge);
  const args = { relationshipId: edge.id, component: { id: "new-queue", technology: "aws-sqs" },
    incoming: { id: "to-queue", arrowId: "to-queue-arrow" },
    outgoing: { id: "from-queue", arrowId: "from-queue-arrow" } };
  const copy = structuredClone(original);
  const failed = insertBetween(copy, { ...args, outgoing: { ...args.outgoing, id: "to-queue" } });
  assert.equal(failed.ok, false);
  assert.equal(failed.errors[0].code, "id-in-use");
  assert.deepEqual(copy, snapshot);
  const changes = insertBetween(copy, args);
  assert.equal(changes.ok, true);
  assert.deepEqual(validateDocument(changes.document), validateDocument(original));
  assert.deepEqual(original, snapshot);
  assert.deepEqual(copy, snapshot);
  assert.deepEqual(changes.document.elements.find(el => el.id === "browser1"), original.elements.find(el => el.id === "browser1"));
  const reloaded = decodeDiagram(JSON.parse(JSON.stringify(encodeDiagram(changes.document)))).document;
  assert.deepEqual(inspectDiagram(reloaded), inspectDiagram(changes.document));
  const projected = inspectDiagram(reloaded, { scope: { kind: "subgraph", ids: ["new-queue"], depth: 1 } });
  assert.equal(projected.nodes.find(node => node.id === "new-queue").technology, "aws-sqs");
  assert.ok(projected.relationships.some(rel => rel.from === "orders" && rel.to === "new-queue"));
  assert.ok(projected.relationships.some(rel => rel.from === "new-queue" && rel.to === "odb"));
});

test("authored labels, appearance, technology and relationship facts remain independent", () => {
  const start = decodeDiagram({ elements: [
    { id: "service", type: "rectangle", text: "Order Service", metadata: { future: ["retain"] } },
    { id: "db", type: "icon", icon: "postgresql", text: "Primary Database", width: 80, height: 80 },
    { id: "s3", type: "icon", icon: "s3" },
  ] }).document;
  const view = inspectDiagram(start);
  assert.equal(view.nodes.find(el => el.id === "service").semantic, undefined);
  assert.equal(view.nodes.find(el => el.id === "s3").technology, "aws-s3");
  assert.equal(start.elements[2].icon, "s3");
  const rotated = applyBatch(start, [{ kind: "element.rotateBy", id: "db", degrees: -30 },
    { kind: "element.scaleBy", id: "db", factor: 2 }]);
  assert.equal(rotated.ok, true);
  assert.deepEqual(inspectDiagram(rotated.document), view);
  assert.equal(inspectEntity(rotated.document, { kind: "element", id: "db" }, { visual: true }).visual.bounds.width, 160);
  const renamed = applyBatch(rotated.document, [{ kind: "element.rename", id: "db", name: "Records" }]);
  assert.equal(inspectDiagram(renamed.document).nodes.find(node => node.id === "db").technology, "postgresql");
  const edited = applyBatch(renamed.document, [
    { kind: "component.replaceTechnology", id: "db", technology: "mongodb" },
    { kind: "element.setSemantics", id: "service", semantic: { responsibility: "Accept orders" } },
    { kind: "connection.create", id: "edge", arrowId: "arrow", start: {elementId:"service"}, end: {elementId:"db"} },
    { kind: "connection.setSemantics", id: "edge", semantic: { kind: "writes-to", direction: "forward" } },
  ]);
  assert.equal(edited.ok, true);
  const projection = inspectDiagram(edited.document, { selection: [{ kind: "element", id: "arrow" }] });
  assert.deepEqual(projection.selected, [{ kind: "connection", id: "edge" }]);
  assert.equal(projection.relationships[0].semantic.kind, "writes-to");
  assert.equal(projection.nodes.find(node => node.id === "db").technology, "mongodb");
  assert.equal(projection.nodes.find(node => node.id === "service").primitive, "rectangle");
  assert.equal(projection.nodes.find(node => node.id === "service").name, "Order Service");
  assert.deepEqual(edited.document.elements[0].metadata, { future: ["retain"] });
  assert.equal(inspectDiagram(edited.document, { limit: 1 }).truncated, true);
  assert.equal(insertBetween(edited.document, { relationshipId: "edge", component: { id: "queue", technology: "aws-sqs" },
    incoming: {id: "i", arrowId:"ia"}, outgoing: {id:"o", arrowId:"oa"} }).errors[0].code, "relationship-meaning");
});

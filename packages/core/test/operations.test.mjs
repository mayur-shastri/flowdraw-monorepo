import test from "node:test";
import assert from "node:assert/strict";
import { applyBatch, decodeDiagram, validateDocument } from "@flowdraw/core/diagram";

const empty = () => decodeDiagram({ title: "Test", elements: [], connections: [] }).document;
const create = (id, x) => ({ kind: "component.create", component: {
  id, technology: "postgresql", placement: { kind: "absolute", point: { x, y: 30 } },
} });
const connect = { kind: "connection.create", id: "rel", arrowId: "arrow",
  start: { elementId: "a" }, end: { elementId: "b" } };

test("an atomic batch can compose transforms without mutating its base", () => {
  const before = empty();
  const ops = [create("a", 0), create("b", 250), connect,
    { kind: "element.scaleBy", id: "a", factor: 2 },
    { kind: "element.rotateBy", id: "a", degrees: -30 },
    { kind: "element.move", id: "b", placement: { kind: "relative", anchorId: "a", side: "right" } }];
  const a = applyBatch(before, ops);
  assert.equal(a.ok, true);
  assert.deepEqual(a, applyBatch(before, ops));
  assert.equal(before.elements.length, 0);
  const [left, right] = a.document.elements;
  assert.equal(left.angle, -Math.PI / 6);
  assert.equal(left.width, 208);
  assert.equal(right.x, left.width + 32);
  assert.deepEqual(validateDocument(a.document), []);
  assert.deepEqual(a.changes.connectionIds, ["rel"]);
  ops[0].component.placement.point.x = -999;
  assert.equal(a.document.elements[0].x, 0);
});

test("failed relationship and invalid payload return actionable errors with no result document", () => {
  const before = empty();
  const result = applyBatch(before, [create("a", 0), connect]);
  assert.equal(result.ok, false);
  assert.equal(result.errors[0].entityId, "b");
  assert.equal(result.errors[0].operationIndex, 1);
  assert.equal("document" in result, false);
  assert.deepEqual(before.connections, []);
  assert.equal(applyBatch(before, [{kind: "element.scaleBy", id: "a", factor: Infinity}]).errors[0].code, "invalid-operation");
});

test("legacy multiple parents remain readable, while new duplicate or cyclic memberships are rejected", () => {
  const { document } = decodeDiagram({ elements: [
    { id: "a", type: "rectangle" },
    { id: "f", type: "frame", children: ["a"] },
    { id: "g", type: "frame", children: ["a"] },
  ] });
  assert.equal(validateDocument(document)[0].code, "multiple-parents");
  assert.equal(applyBatch(document, [{ kind: "element.rename", id: "a", name: "Orders" }]).ok, true);
  const invalid = applyBatch(document, [
    { kind: "frame.setMembers", id: "f", memberIds: ["g"] },
    { kind: "frame.setMembers", id: "g", memberIds: ["f"] },
  ]);
  assert.ok(invalid.errors.some(issue => issue.code === "containment-cycle"));
  assert.deepEqual(document.elements[1].children, ["a"]);
});

test("deleting connected entities requires a policy and frees or removes links", () => {
  const built = applyBatch(empty(), [create("a", 0), create("b", 250), connect]);
  assert.equal(built.ok, true);
  const base = built.document;
  const reject = applyBatch(base, [{kind: "element.delete", id: "a", relationships: "reject"}]);
  assert.equal(reject.errors[0].code, "element-connected");
  const detached = applyBatch(base, [{kind: "element.delete", id: "a", relationships: "detach"}]);
  assert.equal(detached.ok, true);
  assert.equal(detached.document.connections[0].startElementId, undefined);
  assert.equal(detached.document.connections[0].endElementId, "b");
  const removed = applyBatch(base, [{kind: "element.delete", id: "arrow", relationships: "detach"}]);
  assert.equal(removed.ok, true);
  assert.equal(removed.document.connections[0].isDeleted, true);
  assert.deepEqual(removed.document.elements[1].connectionIds, []);
});

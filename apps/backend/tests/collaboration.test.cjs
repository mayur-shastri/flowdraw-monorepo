const assert = require("node:assert/strict");
const { test } = require("node:test");
const { decodeDiagram, applyCommitPatch } = require("@flowdraw/core");
const { MutationCoordinator } = require("../src/collaboration/coordinator");

const shape = id => ({ id, kind: "primitive.create", primitive: {
  type: "rectangle", bounds: { x: 10, y: 10, width: 60, height: 40 },
} });
const move = (id, x = 5) => ({ kind: "elements.translate", ids: [id], delta: { x, y: 0 } });
const basis = ({ generation, revision, token }) => ({ generation, revision, token });
function fixture() {
  const rows = new Map();
  const events = [];
  const writes = [];
  const roles = { john: "OWNER", jane: "EDIT", viewer: "VIEW" };
  let document = decodeDiagram({ title: "Fixture", elements: [], connections: [] }).document;
  let saved = null;
  let fail = false;
  let write = async () => {};
  const store = {
    async get(id) { if (fail) throw Error("Redis offline"); return structuredClone(rows.get(id) ?? null); },
    async put(id, stamp, next) {
      if ((rows.get(id)?.stamp ?? null) !== stamp) return false;
      rows.set(id, structuredClone(next));
      return true;
    },
    async remove(id) { rows.delete(id); },
  };
  const repository = {
    async read(actor) { return roles[actor] ? { title: "Fixture", role: roles[actor], saved, load: async () => document } : null; },
    async write(actor, id, snapshot, marker) {
      await write();
      document = snapshot.document;
      saved = marker;
      writes.push(saved);
      return true;
    },
  };
  const coordinator = new MutationCoordinator(store, repository, (id, event) => events.push(event));
  const join = (actor, stream) => coordinator.join(actor, "diagram", stream);
  const mutation = (actor, session, sequence, operations, base = session, predecessors) =>
    coordinator.mutate(actor, { diagramId: "diagram", stream: session.stream, sequence, base: basis(base),
      command: Array.isArray(operations) ? { operations, ...(predecessors ? { predecessors } : {}) } : operations });
  return { coordinator, join, mutation, events, rows, writes, roles, setFail: value => { fail = value; },
    setWrite: fn => { write = fn; } };
}

test("shared revision orders independent edits, deduplicates retries and rejects conflicts", async () => {
  const { join, mutation, events } = fixture();
  const [john, jane, viewer] = await Promise.all([join("john"), join("jane"), join("viewer")]);
  assert.equal(john.generation, jane.generation);
  const [a, b] = await Promise.all([
    mutation("john", john, 1, [shape("postgres")]),
    mutation("jane", jane, 1, [shape("redis")]),
  ]);
  assert.equal(a.ok && b.ok, true);
  assert.deepEqual(await mutation("john", john, 1, [shape("postgres")]), { ...a, duplicate: true });
  assert.equal((await mutation("john", john, 1, [shape("forged")])).code, "outcome_unknown");
  assert.equal((await mutation("viewer", viewer, 1, [shape("blocked")])).code, "forbidden");
  await assert.rejects(join("unrelated"), /access denied/);
  const current = await join("john", john.stream);
  assert.equal(current.revision, 2);
  const first = await mutation("john", john, 2, [move("postgres")], current);
  const second = await mutation("jane", jane, 2, [move("redis")], current);
  assert.equal(first.ok && second.ok, true);
  assert.equal((await mutation("jane", jane, 3, [move("postgres")], current)).code, "conflict");
  const now = await join("jane", jane.stream);
  const failure = await mutation("jane", jane, 4, [shape("atomic"), move("missing")], now);
  assert.equal(failure.code, "invalid");
  const next = await join("jane", jane.stream);
  assert.equal(next.revision, 4);
  assert.equal(next.document.elements.some(item => item.id === "atomic"), false);
  assert.deepEqual(events.filter(event => event.type === "commit").reduce(
    (document, event) => applyCommitPatch(document, event.value.patch), john.document), next.document);
});

test("Save captures a revision, tolerates intervening edits and keeps Redis outage fail closed", async () => {
  const { join, mutation, coordinator, writes, rows, setFail, setWrite } = fixture();
  const john = await join("john");
  const a = await mutation("john", john, 1, [shape("postgres")]);
  assert.equal(writes.length, 0);
  let release, captured;
  const writing = new Promise(resolve => { captured = resolve; });
  setWrite(() => new Promise(resolve => { release = resolve; captured(); }));
  const save = coordinator.save("john", "diagram", a.revision);
  await writing;
  const b = await mutation("john", john, 2, [move("postgres")], a.revision);
  assert.ok(b.ok);
  release();
  assert.equal((await save).revision, 1);
  const current = await join("john", john.stream);
  assert.equal(current.revision, 2);
  assert.equal(current.saved.revision, 1);
  setFail(true);
  assert.equal((await mutation("john", john, 3, [shape("blocked")], current)).code, "unavailable");
  await assert.rejects(coordinator.save("john", "diagram", basis(current)), /offline/);
  assert.equal(writes.length, 1);
  setFail(false);
  rows.clear();
  const recovered = await join("john", john.stream);
  assert.notEqual(recovered.generation, current.generation);
  assert.equal(recovered.document.elements[0].x, 10);
  assert.equal((await mutation("john", john, 3, [shape("stale")], current)).code, "generation");
});

test("undo and redo are stream-owned and preserve unrelated edits", async () => {
  const { join, mutation, roles } = fixture();
  const john = await join("john");
  const jane = await join("jane");
  const a = await mutation("john", john, 1, [shape("postgres")]);
  const b = await mutation("john", john, 2, [move("postgres")], a.revision);
  const c = await mutation("jane", jane, 1, [shape("redis")], b.revision);
  assert.ok(c.ok);
  assert.equal((await mutation("jane", john, 3, { direction: "undo" }, c.revision)).code, "outcome_unknown");
  const undo = await mutation("john", john, 3, { direction: "undo" }, c.revision);
  assert.ok(undo.ok);
  let current = await join("john", john.stream);
  assert.equal(current.document.elements.find(item => item.id === "postgres").x, 10);
  assert.equal(current.document.elements.length, 2);
  assert.ok((await mutation("john", john, 4, { direction: "redo" }, undo.revision)).ok);
  current = await join("john", john.stream);
  const remote = await mutation("jane", jane, 2, [move("postgres")], current);
  assert.ok(remote.ok);
  assert.equal((await mutation("john", john, 5, { direction: "undo" }, remote.revision)).code, "conflict");
  roles.john = "VIEW";
  assert.equal((await mutation("john", john, 6, [shape("revoked")], remote.revision)).code, "forbidden");
});

test("expired outcomes fail closed and accepted predecessor dependencies preserve intent", async () => {
  const { join, mutation, rows } = fixture();
  const john = await join("john");
  const a = await mutation("john", john, 1, [shape("postgres")]);
  assert.ok(a.ok);
  const b = await mutation("john", john, 2, [move("postgres")], john, [1]);
  assert.ok(b.ok);
  const bad = await mutation("john", john, 3, [move("missing")], b.revision);
  assert.equal(bad.code, "invalid");
  assert.equal((await mutation("john", john, 4, [move("postgres")], b.revision, [3])).code, "conflict");
  for (let sequence = 5; sequence < 45; sequence++) {
    assert.ok((await mutation("john", john, sequence, [move("postgres", 0)], b.revision)).ok);
  }
  const stream = rows.get("diagram").streams[john.stream];
  assert.equal(stream.replies.length, 32);
  assert.equal(rows.get("diagram").revision, 2);
  assert.equal((await mutation("john", john, 1, [shape("postgres")])).code, "outcome_unknown");
});

test("stale frame, ordering and connector edits fail without changing the latest topology", async () => {
  const { join, mutation, coordinator } = fixture();
  const john = await join("john");
  const jane = await join("jane");
  const created = await mutation("john", john, 1, [shape("a"), shape("b"),
    { kind: "frame.group", id: "region", name: "Region", memberIds: ["a", "b"] },
    { kind: "connection.create", id: "edge", arrowId: "arrow", start: { elementId: "a" }, end: { elementId: "b" } },
  ]);
  assert.ok(created.ok);
  const moveChild = await mutation("jane", jane, 1, [move("a")], created.revision);
  assert.ok(moveChild.ok);
  assert.equal((await mutation("john", john, 2, [move("region")], created.revision)).code, "conflict");
  assert.equal((await mutation("john", john, 3,
    [{ kind: "elements.order", ids: ["b"], direction: "forward" }], created.revision)).code, "conflict");
  const deleted = await mutation("jane", jane, 2, [{ kind: "element.delete", id: "a", relationships: "cascade" }], moveChild.revision);
  assert.ok(deleted.ok);
  assert.equal((await mutation("john", john, 4,
    [{ kind: "connection.reconnect", id: "edge", end: "end", target: { elementId: "b" } }], moveChild.revision)).code, "conflict");
  assert.equal((await coordinator.probe("jane", "diagram")).revision, deleted.revision.revision);
});

test("a restored Redis revision cannot authenticate a newer browser witness", async () => {
  const { coordinator, join, mutation, rows } = fixture();
  const john = await join("john");
  const before = structuredClone(rows.get("diagram"));
  const accepted = await mutation("john", john, 1, [shape("vanished")]);
  assert.ok(accepted.ok);
  rows.set("diagram", before);
  const resumed = await coordinator.join("john", "diagram", john.stream, () => {}, accepted.revision);
  assert.equal(resumed.continuity, false);
  assert.equal((await mutation("john", john, 1, [move("vanished")], accepted.revision)).code, "outcome_unknown");
});

test("competing Save requests persist in capture order while edits continue", async () => {
  const { coordinator, join, mutation, setWrite, writes } = fixture();
  const john = await join("john");
  const one = await mutation("john", john, 1, [shape("postgres")]);
  let startWrite, unblock;
  const entered = new Promise(resolve => { startWrite = resolve; });
  setWrite(() => new Promise(resolve => { unblock = resolve; startWrite(); }));
  const first = coordinator.save("john", "diagram", one.revision);
  await entered;
  const two = await mutation("john", john, 2, [move("postgres")], one.revision);
  const second = coordinator.save("jane", "diagram", two.revision);
  setWrite(async () => {});
  unblock();
  assert.deepEqual((await Promise.all([first, second])).map(save => [save.revision, save.savedBy]), [[1, "john"], [2, "jane"]]);
  assert.deepEqual(writes.map(save => save.revision), [1, 2]);
  setWrite(async () => { throw Error("PostgreSQL unavailable"); });
  const three = await mutation("john", john, 3, [move("postgres")], two.revision);
  await assert.rejects(coordinator.save("john", "diagram", three.revision), /PostgreSQL unavailable/);
  assert.equal((await coordinator.probe("john", "diagram")).saved.revision, 2);
});

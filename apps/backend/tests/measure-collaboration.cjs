const assert = require("node:assert/strict");
const { performance } = require("node:perf_hooks");
const { createClient } = require("redis");
const { applyBatch, decodeDiagram, previewGesture, staleDependencies } = require("@flowdraw/core");
const { redisStore } = require("../dist/collaboration/store");
const { MutationCoordinator } = require("../dist/collaboration/coordinator");
const sample = require("../../frontend/src/fixtures/three-tier-aws.json");

function stats(values) {
  const ordered = values.slice().sort((a, b) => a - b);
  return { p50: +ordered[Math.floor(ordered.length * .5)].toFixed(3),
    p95: +ordered[Math.floor(ordered.length * .95)].toFixed(3) };
}
async function measure(redis, count) {
  const id = "benchmark-" + process.pid + "-" + count;
  const row = decodeDiagram(sample).document;
  const rectangle = row.elements.find(element => element.type === "rectangle") ?? row.elements.find(element => element.type === "icon");
  const document = { ...row, elements: [...row.elements, ...Array.from({ length: count }, (_, index) =>
    ({ ...rectangle, id: "benchmark-extra-" + index, x: index * 160, connectionIds: [] }))] };
  const repository = { read: async () => ({ role: "OWNER", title: document.title, saved: null, load: async () => document }),
    write: async () => true };
  const store = redisStore(redis);
  const patchSizes = [];
  const coordinator = new MutationCoordinator(store, repository, (_id, event) => {
    patchSizes.push(Buffer.byteLength(JSON.stringify(event.value)));
  });
  const stream = await coordinator.join("owner", id);
  const operation = { kind: "elements.translate", ids: [rectangle.id], delta: { x: 2, y: 1 } };
  const duration = [], dependencies = [], serialization = [], gesture = [];
  for (let run = 0; run < 55; run++) {
    const start = performance.now();
    for (let tick = 1; tick <= 30; tick++) {
      previewGesture(document, { ...operation, delta: { x: tick, y: 1 } });
    }
    assert.ok(applyBatch(document, [operation]).ok);
    if (run > 4) gesture.push(performance.now() - start);
  }
  let { generation, revision, token } = stream;
  for (let sequence = 1; sequence <= 65; sequence++) {
    let start = performance.now();
    staleDependencies(document, [operation]);
    if (sequence > 15) dependencies.push(performance.now() - start);
    start = performance.now();
    const reply = await coordinator.mutate("owner", { diagramId: id, stream: stream.stream, sequence,
      base: { generation, revision, token }, command: { operations: [operation] } });
    assert.ok(reply.ok, JSON.stringify(reply));
    ({ generation, revision, token } = reply.revision);
    if (sequence > 15) duration.push(performance.now() - start);
  }
  const state = await store.get(id);
  const history = Object.values(state.streams)[0];
  assert.equal(history.replies.length, 32);
  assert.equal(history.undo.length, 50);
  let encoded;
  for (let index = 0; index < 50; index++) {
    const start = performance.now();
    encoded = JSON.stringify(state);
    JSON.parse(encoded);
    serialization.push(performance.now() - start);
  }
  const wall = performance.now();
  await Promise.all(Array.from({ length: 4 }, async (_, lane) => {
    const diagram = id + "-lane-" + lane;
    const joined = await coordinator.join("owner", diagram);
    let base = { generation: joined.generation, revision: joined.revision, token: joined.token };
    for (let sequence = 1; sequence <= 25; sequence++) {
      const reply = await coordinator.mutate("owner", { diagramId: diagram, stream: joined.stream, sequence,
        base, command: { operations: [operation] } });
      assert.ok(reply.ok);
      base = reply.revision;
    }
    await store.remove(diagram);
  }));
  const throughput = 100_000 / (performance.now() - wall);
  console.log(JSON.stringify({ elements: state.document.elements.length, coordinatorMs: stats(duration), localThirtyTickGestureMs: stats(gesture),
    dependenciesMs: stats(dependencies), encodePlusDecodeMs: stats(serialization),
    redisStateBytes: Buffer.byteLength(encoded), canonicalBytes: Buffer.byteLength(JSON.stringify(state.document)),
    redisMemoryBytes: await redis.sendCommand(["MEMORY", "USAGE", "flowdraw:live:v1:" + id]),
    retryBytes: Buffer.byteLength(JSON.stringify(Object.values(state.streams)[0].replies)),
    historyBytes: Buffer.byteLength(JSON.stringify(Object.values(state.streams)[0].undo)),
    patchBytes: patchSizes[0], fourDiagramBatchesPerSecond: +throughput.toFixed(1) }));
  await store.remove(id);
}

async function wireLatency(origin) {
  const { io } = require("../../frontend/node_modules/socket.io-client");
  const token = "fixture." + Buffer.from(JSON.stringify({
    sub: "owner", exp: Math.floor(Date.now() / 1000) + 300,
  })).toString("base64url") + ".fixture";
  const created = await fetch(origin + "/diagrams/create", { method: "POST", headers: { Authorization: "Bearer " + token } });
  assert.ok(created.ok);
  const body = await created.json();
  const diagramId = body.id ?? body.diagram?.id;
  assert.ok(diagramId);
  const socket = io(origin, { transports: ["websocket"], auth: { version: 1, token }, timeout: 5000 });
  try {
    await new Promise((resolve, reject) => { socket.once("connect", resolve); socket.once("connect_error", reject); });
    const joined = await socket.timeout(5000).emitWithAck("collab:join", { diagramId });
    assert.ok(joined.ok);
    let { generation, revision, token: tokenAtRevision, stream } = joined.value;
    const values = [];
    for (let sequence = 1; sequence <= 55; sequence++) {
      const operation = sequence === 1
        ? { kind: "primitive.create", id: "measurement", primitive: { type: "rectangle",
          bounds: { x: 10, y: 20, width: 50, height: 40 } } }
        : { kind: "elements.translate", ids: ["measurement"], delta: { x: 1, y: 0 } };
      const start = performance.now();
      const ack = await socket.timeout(5000).emitWithAck("collab:mutate", {
        diagramId, stream, sequence, base: { generation, revision, token: tokenAtRevision }, command: { operations: [operation] },
      });
      assert.ok(ack.ok, JSON.stringify(ack));
      ({ generation, revision, token: tokenAtRevision } = ack.revision);
      if (sequence > 5) values.push(performance.now() - start);
    }
    console.log(JSON.stringify({ oneElementSocketAcknowledgementMs: stats(values) }));
  } finally {
    socket.disconnect();
    await fetch(origin + "/diagrams/workspace/" + diagramId, { method: "DELETE", headers: { Authorization: "Bearer " + token } });
  }
}

async function main() {
  const url = process.env.FLOWDRAW_TEST_REDIS;
  if (!url || !/^redis:\/\/127\.0\.0\.1:\d+$/.test(url)) throw Error("Use a disposable localhost Redis.");
  const redis = createClient({ url });
  redis.on("error", error => console.error(error.message));
  await redis.connect();
  try {
    if (process.env.FLOWDRAW_TEST_WIRE_ONLY !== "1") {
      await measure(redis, 0);
      await measure(redis, 2000);
    }
    const origin = process.env.FLOWDRAW_TEST_ORIGIN;
    if (origin && /^http:\/\/127\.0\.0\.1:\d+$/.test(origin)) await wireLatency(origin);
  }
  finally { await redis.quit(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });

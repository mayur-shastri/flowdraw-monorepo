const assert = require("node:assert/strict");
const { chromium } = require(process.env.FLOWDRAW_PLAYWRIGHT_MODULE ?? "playwright");

const origin = process.env.FLOWDRAW_TEST_ORIGIN;
if (!origin || !/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(origin)) {
  throw new Error("Set FLOWDRAW_TEST_ORIGIN to the disposable localhost stack.");
}
const expires = Math.floor(Date.now() / 1000) + 3600;
const token = role => ["fixture", Buffer.from(JSON.stringify({ exp: expires, sub: role })).toString("base64url"), "fixture"].join(".");
async function api(path, role, method = "GET", body) {
  const response = await fetch(origin + path, { method, headers: { Authorization: "Bearer " + token(role),
    ...(body && { "Content-Type": "application/json" }) }, body: body && JSON.stringify(body) });
  return { status: response.status, body: response.status === 204 ? undefined : await response.json() };
}
async function inspect(page) {
  return page.evaluate(async () => {
    const tab = sessionStorage.getItem("flowdraw-collaboration-tab:" + window.fixtureRole);
    const db = await new Promise((resolve, reject) => {
      const req = indexedDB.open("flowdraw-collaboration", 1);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return new Promise((resolve, reject) => {
      const req = db.transaction("recovery").objectStore("recovery").get(window.fixtureRole + ":legacy:" + tab);
      req.onsuccess = () => { resolve(req.result); db.close(); };
      req.onerror = () => reject(req.error);
    });
  });
}
async function waitFor(check, message, timeout = 11000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (await check()) return;
    await new Promise(resolve => setTimeout(resolve, 80));
  }
  assert.fail(message);
}
async function main() {
  const browser = await chromium.launch({ executablePath: process.env.FLOWDRAW_CHROME });
  try {
    const contexts = await Promise.all(["owner", "editor", "viewer"].map(async role => {
      const context = await browser.newContext({ viewport: { width: 1440, height: 950 } });
      await context.addInitScript(({ role, accessToken, expires }) => {
        window.fixtureRole = role;
        localStorage.setItem("sb-127-auth-token", JSON.stringify({ access_token: accessToken,
          refresh_token: "fixture", expires_at: expires, expires_in: 3600, token_type: "bearer",
          user: { id: role, email: role + "@example.invalid", user_metadata: { name: role }, aud: "authenticated" } }));
      }, { role, accessToken: token(role), expires });
      return context;
    }));
    const [owner, editor, viewer] = await Promise.all(contexts.map(context => context.newPage()));
    const errors = [];
    for (const page of [owner, editor, viewer]) page.on("pageerror", error => errors.push(error.message));
    let dropped = 0;
    let dropAcknowledgement = false;
    let droppedAcknowledgements = 0;
    let delayNextMutation = false;
    await editor.routeWebSocket(/socket\.io.*transport=websocket/, route => {
      const server = route.connectToServer();
      route.onMessage(message => {
        if (delayNextMutation && typeof message === "string" && message.includes('"collab:mutate"')) {
          delayNextMutation = false;
          setTimeout(() => server.send(message), 180);
        } else server.send(message);
      });
      server.onMessage(message => {
        if (typeof message === "string" && message.startsWith('42["collab:commit"') && dropped === 0) {
          dropped++;
          return;
        }
        if (dropAcknowledgement && typeof message === "string" && /^43\d+\[\{"ok":true,"changed":true/.test(message)) {
          droppedAcknowledgements++;
          dropAcknowledgement = false;
          route.close({ code: 1001, reason: "Fixture lost acknowledgement" });
          return;
        }
        route.send(message);
      });
    });
    await Promise.all([owner, editor, viewer].map(async page => {
      await page.goto(origin + "/draw?id=legacy");
      await page.locator("#flowdraw-canvas").waitFor();
      await waitFor(async () => Boolean((await inspect(page))?.base), "initial persisted live snapshot");
    }));
    const before = await inspect(owner);
    const count = before.base.document.elements.length;
    const durable = await api("/diagrams/get/legacy", "owner");
    assert.equal(durable.status, 200);
    assert.equal((await api("/diagrams/legacy/update", "owner", "PATCH", {})).status, 410);
    assert.equal((await api("/diagrams/legacy/save", "viewer", "POST", { ...before.base, elements: [] })).status, 400);
    const rect = await owner.locator("#flowdraw-canvas").boundingBox();
    await owner.getByTitle("Rectangle", { exact: true }).click();
    await owner.mouse.move(rect.x + 375, rect.y + 265);
    await owner.mouse.down();
    await owner.mouse.move(rect.x + 500, rect.y + 340, { steps: 12 });
    await owner.mouse.up();
    await waitFor(async () => (await inspect(owner))?.base.revision === before.base.revision + 1, "own edit acknowledged");
    await waitFor(async () => (await inspect(editor))?.base.document.elements.length === count + 1, "heartbeat recovered the remote edit");
    assert.equal(dropped, 1);
    assert.equal((await inspect(viewer)).base.revision, before.base.revision + 1);
    assert.deepEqual((await api("/diagrams/get/legacy", "owner")).body.elements, durable.body.elements);
    await owner.getByRole("button", { name: "Undo", exact: true }).click();
    await waitFor(async () => (await inspect(editor))?.base.document.elements.length === count, "remote undo");
    await owner.getByRole("button", { name: "Redo", exact: true }).click();
    await waitFor(async () => (await inspect(editor))?.base.document.elements.length === count + 1, "remote redo");
    const entry = (await inspect(owner)).base;
    const rev = { generation: entry.generation, revision: entry.revision, token: entry.token };
    assert.equal((await api("/diagrams/legacy/save", "viewer", "POST", rev)).status, 403);
    assert.equal((await api("/diagrams/legacy/save", "owner", "POST", rev)).status, 200);
    assert.equal((await api("/diagrams/get/legacy", "owner")).body.elements.length, count + 1);
    await editor.reload();
    await editor.locator("#flowdraw-canvas").waitFor();
    await waitFor(async () => (await inspect(editor))?.base.saved?.revision === rev.revision, "saved revision after reload");
    const afterSave = (await inspect(editor)).base.revision;
    dropAcknowledgement = true;
    delayNextMutation = true;
    await editor.getByTitle("Rectangle", { exact: true }).click();
    const editorCanvas = await editor.locator("#flowdraw-canvas").boundingBox();
    await editor.mouse.move(editorCanvas.x + 545, editorCanvas.y + 280);
    await editor.mouse.down();
    await editor.mouse.move(editorCanvas.x + 660, editorCanvas.y + 350, { steps: 8 });
    await editor.mouse.up();
    await waitFor(async () => {
      const current = await inspect(editor);
      return droppedAcknowledgements === 1 && current?.pending.length === 0 &&
        current.base.revision === afterSave + 1;
    }, "lost acknowledgement retry applies exactly once", 18000);
    assert.equal((await api("/diagrams/get/legacy", "owner")).body.elements.length, count + 1);
    const secondOwner = await contexts[0].newPage();
    await secondOwner.goto(origin + "/draw?id=legacy");
    await secondOwner.locator("#flowdraw-canvas").waitFor();
    await waitFor(async () => (await inspect(secondOwner))?.base.revision === afterSave + 1, "second owner tab joins the live revision");
    const firstKey = await owner.evaluate(() => sessionStorage.getItem("flowdraw-collaboration-tab:owner"));
    const secondKey = await secondOwner.evaluate(() => sessionStorage.getItem("flowdraw-collaboration-tab:owner"));
    assert.notEqual(firstKey, secondKey);
    assert.equal((await api("/diagrams/workspace/legacy/membership", "viewer", "DELETE")).status, 204);
    await viewer.getByRole("alert").filter({ hasText: "Your diagram access has been removed." }).waitFor();
    assert.deepEqual(errors, []);
    console.log("Three authenticated browsers passed join, shared edit, lost-final-event recovery, delayed-ack deduplication, undo/redo, save roles and reload.");
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });

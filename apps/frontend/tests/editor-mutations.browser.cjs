const assert = require("node:assert/strict");
const http = require("node:http");
const path = require("node:path");
const { createServer } = require("vite");
const { chromium } = require(process.env.FLOWDRAW_PLAYWRIGHT_MODULE ?? "playwright");
const root = path.resolve(__dirname, "..");
const backend = require("node:module").createRequire(path.resolve(root, "../backend/package.json"));
const { Server } = backend("socket.io");
const { MutationCoordinator } = require("../../backend/dist/collaboration/coordinator");
const { decodeDiagram } = backend("@flowdraw/core");

async function main() {
  process.chdir(root);
  const server = http.createServer();
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const origin = "http://127.0.0.1:" + server.address().port;
  process.env.VITE_BACKEND_URL = origin;
  const vite = await createServer({ root, server: { middlewareMode: true, hmr: false }, appType: "spa" });
  const element = { id: "visible", x: 140, y: 160, width: 120, height: 60, type: "rectangle", style: {strokeColor:"#000", strokeWidth:2} };
  const deleted = { id: "tombstone", type: "rectangle", x: 10000, y: 10000, width: 200, height: 200, isDeleted: true };
  const frame = {...element, id: "frame", type: "frame", x: 620, y: 170, width: 180, height: 200, children: ["member"], text: "Group"}; const member = {...element, id: "member", x: 660, y: 205, width: 80, height: 50}; const now = new Date().toISOString();
  server.on("request", (req, res) => {
    if (!/^\/(diagrams|users|invitations)\//.test(req.url)) return vite.middlewares(req, res);
    res.setHeader("Content-Type", "application/json");
    if (req.url === "/diagrams/workspace") {
      return res.end(JSON.stringify([{ id: "saved", title: "Saved architecture", createdAt: now, updatedAt: now, access: "OWNER", starred: false }]));
    }
    if (req.url === "/diagrams/get/saved") return res.end(JSON.stringify({ id: "saved", title: "Saved architecture", accessLevel: "OWNER", elements: [element,frame,member], connections: [] })); if (req.url === "/diagrams/workspace/previews") {
      return res.end(JSON.stringify([{ id: "saved", elements: [element, deleted], connections: [] }]));
    }
    res.end(JSON.stringify(req.url === "/users/profile" ? { name: "Fixture" } : { invitations: [] }));
  });
  let state;
  const io = new Server(server);
  const coordinator = new MutationCoordinator({
    get: async () => structuredClone(state ?? null),
    put: async (_id, expected, next) => {
      assert.equal(state?.stamp ?? null, expected);
      state = structuredClone(next);
      return true;
    },
    remove: async () => { state = undefined; },
  }, {
    read: async () => ({ title: "Saved architecture", role: "OWNER", saved: null,
      load: async () => decodeDiagram({ title: "Saved architecture", elements: [element, frame, member] }).document }),
    write: async () => true,
  }, (_id, event) => io.emit("collab:" + event.type, event.value));
  io.on("connection", socket => {
    socket.on("collab:join", async (request, reply) => reply({ ok: true,
      value: await coordinator.join("fixture", "saved", request.stream, () => {}, request.witness), peers: [] }));
    socket.on("collab:probe", async reply => reply({ ok: true, value: await coordinator.probe("fixture", "saved") }));
    socket.on("collab:mutate", async (request, reply) => reply(await coordinator.mutate("fixture", request)));
  });
  const browser = await chromium.launch({ executablePath: process.env.FLOWDRAW_CHROME });
  try {
    const context = await browser.newContext({ deviceScaleFactor: 2, colorScheme: "dark", viewport: {width: 1600, height: 1000} });
    await context.route("**/src/utils/supabaseClient.ts*", route => route.fulfill({ status: 200, contentType: "text/javascript", body: `
      const session={access_token:"local-fixture",user:{id:"fixture",email:"fixture@example.invalid",app_metadata:{}}};
      const auth={getSession:async()=>({data:{session},error:null}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}})};
      export const supabase={auth}; export const getSupabase=()=>supabase; export const isSupabaseConfigured=()=>true;
    ` }));
    const page = await context.newPage(); page.setDefaultTimeout(8000);
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.goto(origin + "/draw?id=saved", {waitUntil:"domcontentloaded", timeout:30000});
    const canvas = page.locator("#flowdraw-canvas");
    const undo = page.getByRole("button", {name: "Undo", exact: true});
    const redo = page.getByRole("button", {name: "Redo", exact: true});
    await undo.waitFor({timeout: 15000});
    const store = async key => {
      await page.getByText("Syncing changes", { exact: true }).waitFor({ state: "hidden" });
      return state.document[key];
    };
    const point = async () => {
      const {x, y} = (await store("elements")).find(element => element.id === "visible");
      return {x, y};
    };
    const rect = await canvas.boundingBox();
    const pos = (x, y) => page.mouse.move(rect.x + x, rect.y + y);
    const drag = async (x, y, endX, endY, steps = 16) => {
      await pos(x, y);
      await page.mouse.down();
      await page.mouse.move(rect.x + endX, rect.y + endY, {steps});
      await page.mouse.up();
    };
    const tool = name => page.locator('button[title="' + name + '"]');
    const visible = async () => (await store("elements")).filter(e => !e.isDeleted);
    const shapeCount = async kind => (await visible()).filter(e => e.type === kind).length;
    const issues=[];
    await tool("Rectangle").click();
    await pos(320,370);
    await page.mouse.down();
    await pos(220,420);
    await pos(440,430);
    await page.mouse.up();
    const rectangle = (await visible()).find(e => e.type === "rectangle" && e.id !== "visible" && e.id !== "member");
    console.log('Cross-quadrant rectangle:', rectangle?.x, rectangle?.y, rectangle?.width, rectangle?.height);
    if (rectangle?.x !== 320 || rectangle?.width !== 120) issues.push('rectangle stays on wrong side after crossing origin');

    await tool("Connector").click();
    await drag(450,230,570,230);
    await canvas.click({position:{x:500,y:230}});
    await tool("Ellipse").click();
    await drag(340,230,410,270);
    console.log('Ellipse after selecting connector:', await shapeCount("ellipse"));
    if (await shapeCount("ellipse") !== 1) issues.push('ellipse disappears after selecting a connector');

    await canvas.click({position:{x:190,y:190}});
    await tool("Diamond").click();
    await drag(190,190,235,220);
    console.log('Diamond drawn over selected rectangle:', await shapeCount("diamond"), 'rectangle position:', await point());
    if (await shapeCount("diamond") !== 1) issues.push('drawing over a selection moves the selected shape');

    assert.deepEqual(issues, []);

    await tool("Select").click();
    await canvas.click({position: {x:180,y:190}});
    const blue = await canvas.evaluate(el => {
      const ctx=el.getContext("2d"), ratio=ctx.getTransform().a; const p=ctx.getImageData(145*ratio,151*ratio,90*ratio,5*ratio).data;
      for(let i=0;i<p.length;i+=4) if(p[i]<95 && p[i+1]<165 && p[i+2]>200 && p[i+3]>200) return true;
      return false;
    });
    assert.equal(blue,true,"Selection outline should be painted");
    await drag(267,190,307,190);
    const byId = async id => (await visible()).find(el=>el.id===id);
    assert.equal((await byId("visible")).width,160);
    await undo.click();
    assert.equal((await byId("visible")).width,120);
    await redo.click();
    assert.equal((await byId("visible")).width,160);
    await undo.click();

    await canvas.click({position:{x:640,y:195}});
    await drag(640,195,690,245);
    assert.equal((await byId("frame")).x,670);
    assert.equal((await byId("member")).x,710);
    await undo.click();
    assert.equal((await byId("frame")).x,620);
    assert.equal((await byId("member")).x,660);

    await tool("Line").click();
    await drag(420,475,500,475);
    assert.equal(await shapeCount("line"),1);
    await tool("Pencil").click();
    await drag(420,494,490,530);
    assert.equal(await shapeCount("freedraw"),1);
    await tool("Rectangle").click();
    const before = await shapeCount("rectangle");
    await canvas.click({position:{x:430,y:450}});
    assert.equal(await shapeCount("rectangle"),before);
    await tool("Eraser").click();
    await drag(130,185,200,185);
    assert.equal(await byId("visible"),undefined);
    await undo.click();
    assert.ok(await byId("visible"));
    await tool("Select").click();
    await canvas.click({position:{x:180,y:190}});
    await drag(200,136,254,190);
    assert.ok(Math.abs((await byId("visible")).angle) > 1, "Rotate through a quarter turn");
    await page.keyboard.press("Control+z");
    assert.equal((await byId("visible")).angle,0);
    await page.keyboard.press("Control+Shift+z");
    assert.ok(Math.abs((await byId("visible")).angle) > 1);
    await page.keyboard.press("Control+z");

    await canvas.click({position:{x:360,y:250},modifiers:["Shift"]}); await canvas.click({position:{x:180,y:190},button:"right"});
    const wrap = page.getByRole("menuitem",{name:/Wrap in container/});
    await wrap.click();
    assert.ok((await visible()).some(frame=>frame.type==="frame" && frame.children.includes("visible")));
    await undo.click();
    assert.ok(!(await visible()).some(frame=>frame.type==="frame" && frame.children.includes("visible")));
    await redo.click();
    assert.ok((await visible()).some(frame=>frame.type==="frame" && frame.children.includes("visible")));
    await undo.click();
    await tool("Select").click();
    await canvas.click({position:{x:175,y:190}});
    const label=page.getByRole("textbox",{name:"Element label"});
    await label.fill("Edited order service");
    assert.notEqual((await byId("visible")).text,"Edited order service");
    await label.press("Enter");
    assert.equal((await byId("visible")).text,"Edited order service");
    await undo.click();
    assert.notEqual((await byId("visible")).text,"Edited order service");
    await redo.click();
    assert.equal((await byId("visible")).text,"Edited order service");
    const opacity=page.getByRole("slider",{name:"Opacity"});
    await opacity.focus();
    await page.keyboard.down("ArrowLeft");
    await page.keyboard.down("ArrowLeft");
    assert.equal((await byId("visible")).style.opacity,1);
    await page.keyboard.up("ArrowLeft");
    assert.ok((await byId("visible")).style.opacity<1);
    await undo.click();
    assert.equal((await byId("visible")).style.opacity,1);

    await tool("Text").click();
    await canvas.click({position:{x:475,y:550}});
    const textbox=page.getByRole("textbox",{name:"Diagram text"});
    await textbox.fill("One undo step");
    await page.getByLabel("Font size").selectOption("24");
    await page.getByRole("button",{name:"Save",exact:true}).click();
    assert.equal((await visible()).find(e=>e.text==="One undo step").style.fontSize,24);
    await undo.click();
    assert.equal(await shapeCount("text"),0);
    await redo.click();
    assert.equal(await shapeCount("text"),1);
    await tool("Text").click();
    await canvas.click({position:{x:480,y:620}});
    await textbox.fill("Cancelled draft");
    await textbox.press("Escape");
    assert.equal(await shapeCount("text"),1);

    const beforeFrames=await shapeCount("frame");
    await tool("Frame").click();
    await drag(520,585,640,670);
    assert.equal(await shapeCount("frame"),beforeFrames+1);
    await undo.click();
    assert.equal(await shapeCount("frame"),beforeFrames);

    await canvas.click({position:{x:175,y:190}});
    const beforeDuplicate=await shapeCount("rectangle");
    await page.keyboard.press("Control+d");
    assert.equal(await shapeCount("rectangle"),beforeDuplicate+1);
    await undo.click();
    assert.equal(await shapeCount("rectangle"),beforeDuplicate);

    await page.getByTitle("Actions",{exact:true}).click();
    const chooserPromise=page.waitForEvent("filechooser");
    await page.getByRole("menuitem",{name:/Import JSON/}).click();
    const chooser=await chooserPromise;
    const primitive=(id,type,x)=>({id,type,x,y:600,width:80,height:40});
    const fixture={app:"flowdraw",version:1,elements:[
      {...primitive("i1","rectangle",20),text:"Imported node"},primitive("i2","ellipse",160),
      {...primitive("ia","arrow",20),connectionId:"ic"},
    ],connections:[{id:"ic",arrowElementId:"ia",startElementId:"i1",endElementId:"i2"}]};
    const edgesBefore=(await store("connections")).filter(c=>!c.isDeleted).length;
    await chooser.setFiles({name:"fixture.flowdraw.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(fixture))});
    const importDeadline = Date.now() + 8000;
    while (!state.document.elements.some(e => e.text === "Imported node" && !e.isDeleted)) {
      if (Date.now() > importDeadline) throw new Error("Imported node did not commit");
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    assert.equal((await store("connections")).filter(c=>!c.isDeleted).length,edgesBefore+1);
    await undo.click();
    assert.equal((await visible()).some(e=>e.text==="Imported node"),false);
    assert.equal((await store("connections")).filter(c=>!c.isDeleted).length,edgesBefore);
    await redo.click();
    assert.equal((await visible()).some(e=>e.text==="Imported node"),true);
    assert.equal((await store("connections")).filter(c=>!c.isDeleted).length,edgesBefore+1);
    let confirmSave;
    const saveResponse = new Promise(resolve => { confirmSave = resolve; });
    await page.route("**/diagrams/saved/save", async route => {
      await saveResponse;
      const saved = await coordinator.save("fixture", "saved", route.request().postDataJSON());
      await route.fulfill({ json: saved });
    }, { times: 1 });
    await page.getByRole("button", { name: "Editor options" }).click();
    await Promise.all([
      page.waitForRequest(request => request.method() === "POST" && request.url().endsWith("/diagrams/saved/save")),
      page.getByRole("menuitem", { name: "Save diagram" }).click(),
    ]);
    const toast = page.getByText("Diagram saved", { exact: true });
    assert.equal(await toast.isVisible(), false, "Save confirmation must wait for the server");
    confirmSave();
    await toast.waitFor();

    console.log("Inspector transactions, text draft and formatting, empty frames, duplication, and atomic chooser import passed.");
    await tool("Pan (hold Space)").click();
    await drag(180,190,235,220);
    assert.deepEqual(await point(),{x:140,y:160},"Panning must not move a selected shape");
    await tool("Select").click();
    const runtimeSource={title:"Parity",elements:[{id:"box",type:"rectangle",x:2,y:3,width:35,height:20}],connections:[]};
    const runtimeOperations=[{kind:"elements.rotate",ids:["box"],pivot:{x:5,y:8},degrees:30},
      {kind:"element.style",ids:["box"],style:{opacity:.4}},
      {kind:"primitive.create",id:"frame",primitive:{type:"frame",bounds:{x:0,y:0,width:100,height:100}}},
      {kind:"frame.setMembers",id:"frame",memberIds:["box"]}];
    const entry = "/@fs/" + require.resolve("@flowdraw/core/diagram").split(path.sep).join("/");
    const browserResult=await page.evaluate(async ({runtimeSource,runtimeOperations,entry})=>{
      const core=await import(entry);
      const result=core.applyBatch(core.decodeDiagram(runtimeSource).document,runtimeOperations);
      return JSON.stringify(result.ok ? core.encodeDiagram(result.document) : result);
    },{runtimeSource,runtimeOperations,entry});
    const nodeCore=require("@flowdraw/core/diagram");
    const expected=nodeCore.applyBatch(nodeCore.decodeDiagram(runtimeSource).document,runtimeOperations);
    assert.equal(expected.ok,true);
    assert.deepEqual(JSON.parse(browserResult),JSON.parse(JSON.stringify(nodeCore.encodeDiagram(expected.document))));
    console.log("Browser ESM and Node CommonJS produced equivalent serialized batch results.");
    assert.deepEqual(errors, []);
    console.log("Crossing the start, shape tool over selection, handles, resize, frame move, line, pencil, empty click, erase, undo and redo passed.");
  } finally {
    await browser.close();
    await io.close();
    await vite.close();
    server.close();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });

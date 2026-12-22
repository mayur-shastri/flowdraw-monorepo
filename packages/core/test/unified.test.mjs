import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  applyBatch, applyDiagramChange, captureDiagramChange, decodeDiagram, encodeDiagram, inspectDiagram,
  insertBetween, MAX_STROKE_POINTS, previewGesture, validateDocument,
} from "@flowdraw/core/diagram";

const empty = () => decodeDiagram({ title: "Unified edits" }).document;
const bounds = { x: 10, y: 20, width: 90, height: 40 };
const shape = (id, type = "rectangle", offset = 0) => ({
  kind: "primitive.create", id, primitive: { type, bounds: { ...bounds, x: bounds.x + offset } },
});
const line = { kind: "primitive.create", id: "line", primitive: { type: "line", start: {x:0,y:20}, end:{x:60,y:80} } };
const pencil = { kind: "primitive.create", id: "pencil", primitive: { type: "freedraw", points: [{x:2,y:3},{x:15,y:8}] } };

function result(base, operations) {
  const applied = applyBatch(base, JSON.parse(JSON.stringify(operations)));
  assert.equal(applied.ok, true, JSON.stringify(applied.errors));
  return applied;
}

test("every generic primitive and formatting operation runs from serialized input", () => {
  const types = ["rectangle", "ellipse", "diamond", "rhombus", "text", "frame"];
  const operations = [...types.map(type => shape(type, type)), line, pencil,
    {kind:"element.rename", id:"text", name:"Order request"},
    {kind:"element.style", ids:["text","rectangle"], style:{fontSize:24,fontFamily:"Arial",textAlign:"center",
      strokeColor:"#123456",backgroundColor:"transparent", opacity:.5, fillStyle:"solid"}},
    {kind:"line.endpoint", id:"line", end:"end", point:{x:60,y:50}},
    {kind:"element.bounds", id:"pencil", bounds:{x:20,y:30,width:26}},
    {kind:"connector.presentation", id:"line", presentation:{lineStyle:"dashed"}},
  ];
  const base = empty(), applied = result(base, operations);
  assert.deepEqual(applied, result(base, operations));
  assert.equal(base.elements.length, 0);
  const byId = id => applied.document.elements.find(el => el.id === id);
  for (const type of types) assert.equal(byId(type).type, type);
  assert.equal(byId("text").text,"Order request");
  assert.equal(byId("text").style.fontSize,24);
  assert.deepEqual(byId("line").endPoint,{x:60,y:50});
  assert.equal(byId("line").height,30);
  assert.deepEqual(byId("pencil").points,[{x:20,y:30},{x:46,y:35}]);
  assert.deepEqual(validateDocument(applied.document),[]);
  const oversized = { ...pencil, primitive: { ...pencil.primitive, points: Array(MAX_STROKE_POINTS+1).fill({x:1,y:1}) } };
  assert.equal(applyBatch(base,[shape("good"),oversized]).ok,false);
  for (const invalid of [
    {kind:"element.style",ids:["rectangle"],style:{id:"replace-identity"}},
    {kind:"element.style",ids:["rectangle"],style:{opacity:2}},
    {kind:"element.bounds",id:"rectangle",bounds:{width:-10}},
    {kind:"line.endpoint",id:"rectangle",end:"end",point:{x:2,y:3}},
    {kind:"connector.presentation",id:"line",presentation:{waypoints:[{x:8,y:12}]}},
  ]) assert.equal(applyBatch(applied.document,[invalid]).ok,false);
});

test("transforms use the same geometry for preview and commit, including nested frame movement", () => {
  const built = result(empty(), [shape("outer","frame"),shape("inner","frame"),shape("child"),
    {kind:"frame.setMembers",id:"inner",memberIds:["child"]},
    {kind:"frame.setMembers",id:"outer",memberIds:["inner"]},
    {kind:"component.create",component:{id:"icon",technology:"postgresql",placement:{kind:"absolute",point:{x:160,y:10}}}},
  ]).document;
  const move = {kind:"elements.translate",ids:["outer","child","icon"],delta:{x:15,y:-3}};
  const shifted = result(built,[move]).document;
  assert.deepEqual(previewGesture(built,move),shifted);
  assert.equal(shifted.elements.find(el=>el.id==="child").x,25);
  assert.equal(shifted.elements.find(el=>el.id==="inner").x,25);
  const resize = {kind:"element.resizeHandle",id:"icon",handle:"nw",delta:{x:-20,y:-24}};
  const resized = result(shifted,[resize]).document;
  assert.deepEqual(previewGesture(shifted,resize),resized);
  const icon = resized.elements.find(el=>el.id==="icon");
  assert.ok(Math.abs(icon.width/icon.height - 104/124)<1e-8);
  assert.equal(icon.x + icon.width,279);
  const rotation = {kind:"elements.rotate",ids:["outer","icon"],pivot:{x:0,y:0},degrees:90};
  const rotated = result(resized,[rotation]).document;
  assert.deepEqual(previewGesture(resized,rotation),rotated);
  assert.equal(rotated.elements.find(el=>el.id==="icon").angle,Math.PI/2);
});

test("duplicate, order, import, disconnect, and scoped history preserve topology", () => {
  const base = result(empty(), [shape("a"), shape("b","ellipse",200),
    {kind:"connection.create", id:"edge", arrowId:"arrow", start:{elementId:"a"},end:{elementId:"b"}},
    {kind:"connector.presentation",id:"arrow",presentation:{routing:"curved",lineStyle:"dotted",startArrow:true,waypoints:[{x:130,y:75}]}},
    {kind:"frame.group",id:"group",name:"Subsystem",memberIds:["a","b"]},
  ]).document;
  const batch = [{kind:"elements.duplicate",ids:["group"],idPrefix:"copy"},
    {kind:"elements.order",ids:["group"],direction:"forward"},
    {kind:"connection.reconnect",id:"edge",end:"end",target:{point:{x:300,y:100}}},
  ];
  const edited = result(base,batch);
  const copy = edited.document.elements.find(el=>el.id.startsWith("copy:") && el.type==="frame");
  assert.equal(copy.children.length,2);
  const edgeCopy = edited.document.connections.find(c=>c.id.startsWith("copy:"));
  assert.ok(copy.children.includes(edgeCopy.startElementId) && copy.children.includes(edgeCopy.endElementId));
  assert.equal(edited.document.elements.find(el=>el.id===edgeCopy.arrowElementId).routing,"curved");
  assert.equal(edited.document.connections.find(c=>c.id==="edge").endElementId,undefined);
  assert.ok(edited.changes.elementIds.includes("group"));
  const receipt = JSON.parse(JSON.stringify(captureDiagramChange(base,edited.document)));
  const unrelated = result(edited.document,[shape("unrelated")]).document;
  const undo = applyDiagramChange(unrelated,receipt,"undo");
  assert.equal(undo.ok,true);
  assert.deepEqual(encodeDiagram({...undo.document,elements:undo.document.elements.filter(e=>e.id!=="unrelated")}),
    JSON.parse(JSON.stringify(encodeDiagram(base))));
  const redo = applyDiagramChange(undo.document,receipt,"redo");
  assert.equal(redo.ok,true);
  assert.equal(redo.document.elements.at(-1).id,"unrelated");
  const imported = result(base,[{kind:"document.import",idPrefix:"import",source:encodeDiagram(edited.document)}]).document;
  assert.ok(imported.elements.some(el=>el.id.startsWith("import:")));
  assert.equal(applyBatch(base,[{kind:"document.import",idPrefix:"error",source:[{id:"future",type:"future-widget"}]}]).ok,false);
  const deletion = result(base,[{kind:"element.delete",id:"a",relationships:"cascade"}]);
  const remove = captureDiagramChange(base,deletion.document);
  assert.equal(applyDiagramChange(deletion.document,remove,"undo").ok,true);
});

test("architecture workflow runs headlessly through operations, compensation and reload", async () => {
  const raw = JSON.parse(await readFile(new URL("../../../apps/frontend/src/fixtures/three-tier-aws.json",import.meta.url),"utf8"));
  const document = decodeDiagram(raw).document;
  const original = structuredClone(document);
  const projection = inspectDiagram(document,{scope:{kind:"neighbors",id:"orders"}});
  const edge = projection.relationships.find(rel=>rel.from==="orders" && rel.to==="odb");
  assert.ok(edge);
  const subsystem = result(document,[{kind:"elements.duplicate",ids:["orders","odb"],idPrefix:"orders-copy"}]);
  const inserted = insertBetween(subsystem.document,{relationshipId:edge.id,component:{id:"queue",technology:"aws-sqs"},
    incoming:{id:"in",arrowId:"in-arrow"},outgoing:{id:"out",arrowId:"out-arrow"}});
  assert.equal(inserted.ok,true);
  const additions = subsystem.changes.elementIds.filter(id=>id.startsWith("orders-copy:"));
  const parent = inserted.document.elements.find(el => el.type === "frame" && el.children.includes("queue"));
  const batch = [{kind:"frame.setMembers",id:parent.id,memberIds:parent.children.filter(id=>id!=="queue")},
    {kind:"elements.translate",ids:[...additions,"queue"],delta:{x:200,y:160}},
    {kind:"frame.group",id:"copy-frame",name:"Queue rollout",memberIds:[...additions,"queue"]},
    {kind:"element.style",ids:["queue"],style:{strokeColor:"#334455",opacity:.8}},
    {kind:"element.rename",id:"queue",name:"Pending orders"},
    {kind:"element.setSemantics",id:"queue",semantic:{responsibility:"Buffer orders"}},
    {kind:"connection.setSemantics",id:"in",semantic:{kind:"publishes-to"}},
  ];
  const edited = result(inserted.document,batch);
  const receipt = captureDiagramChange(inserted.document,edited.document);
  const undo = applyDiagramChange(edited.document,receipt,"undo");
  assert.equal(undo.ok,true);
  const redo = applyDiagramChange(undo.document,receipt,"redo");
  assert.equal(redo.ok,true);
  const reload = decodeDiagram(JSON.parse(JSON.stringify(encodeDiagram(redo.document)))).document;
  assert.deepEqual(inspectDiagram(reload),inspectDiagram(edited.document));
  assert.deepEqual(validateDocument(reload),[]);
  const queue = reload.elements.find(e=>e.id==="queue");
  assert.equal(queue.text,"Pending orders");
  assert.equal(queue.style.opacity,.8);
  assert.equal(queue.semantic.responsibility,"Buffer orders");
  assert.equal(reload.elements.find(e=>e.id==="copy-frame").children.includes("queue"),true);
  assert.equal(inspectDiagram(reload).relationships.find(r=>r.id==="in").semantic.kind,"publishes-to");
  assert.deepEqual(document,original);
});

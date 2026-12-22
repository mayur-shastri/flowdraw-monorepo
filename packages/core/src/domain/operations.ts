import { componentCatalog, type ComponentCatalog } from "./catalog.js";
import { decodeDiagram, equalJson, isJson, jsonObject, type DiagramIssue } from "./codec.js";
import { defaultStyle, type ArrowElement, type Connection, type DiagramDocument, type DrawElement,
  type ElementStyle, type EntitySemantics, type Json, type JsonObject, type Point, type RelationshipSemantics } from "./model.js";
import { alignElements, bboxOf, bringForward, distributeElements, duplicateElements, frameDescendants, moveWithFrames, remapImportIds, resizeWithAspect, sendBackward, wrapInFrame,
  type AlignMode, type Box, type DistributeMode, type ResizeDirectionKind } from "./diagramOps.js";
import { resolveAnchor } from "./anchors.js";
import { applyShapePatches, reassignEndpoint } from "./connectionEdit.js";
import { additionalIssues, validateDocument } from "./validation.js";

type Placement =
  | { kind: "absolute"; point: Point }
  | { kind: "relative"; anchorId: string; side: "right" | "left" | "above" | "below"; gap?: number }
  | { kind: "between"; from: string; to: string };

export type OperationEndpoint = { elementId: string; point?: Point } | { point: Point };
type End = OperationEndpoint;
export type StylePatch = Partial<Omit<ElementStyle, "text">>;
export type ConnectorPresentation = Partial<Pick<ArrowElement, "routing" | "startArrow" | "lineStyle" | "waypoints">>;
type Primitive =
  | { type: "rectangle" | "ellipse" | "diamond" | "rhombus" | "frame" | "text"; bounds: Box; text?: string }
  | { type: "line"; start: Point; end: Point }
  | { type: "freedraw"; points: Point[] };
export const MAX_STROKE_POINTS = 8192;
interface ComponentInput {
  id: string;
  technology: string;
  name?: string;
  properties?: JsonObject;
  placement: Placement;
}
export type DiagramOperation =
  | { kind: "primitive.create"; id: string; primitive: Primitive; style?: StylePatch }
  | { kind: "element.style"; ids: readonly string[]; style: StylePatch }
  | { kind: "elements.translate"; ids: readonly string[]; delta: Point }
  | { kind: "elements.rotate"; ids: readonly string[]; pivot: Point; degrees: number }
  | { kind: "element.bounds"; id: string; bounds: Partial<Box> }
  | { kind: "element.resizeHandle"; id: string; handle: ResizeDirectionKind; delta: Point }
  | { kind: "line.endpoint"; id: string; end: "start" | "end"; point: Point }
  | { kind: "connector.presentation"; id: string; presentation: ConnectorPresentation }
  | { kind: "elements.order"; ids: readonly string[]; direction: "forward" | "backward" }
  | { kind: "elements.duplicate"; ids: readonly string[]; idPrefix: string }
  | { kind: "document.import"; source: Json; idPrefix: string }
  | { kind: "component.create"; component: ComponentInput }
  | { kind: "component.replaceTechnology"; id: string; technology: string; properties?: JsonObject }
  | { kind: "component.setProperties"; id: string; properties: JsonObject }
  | { kind: "element.rename"; id: string; name: string }
  | { kind: "element.setSemantics"; id: string; semantic: EntitySemantics | null }
  | { kind: "element.move"; id: string; placement: Placement }
  | { kind: "element.resize"; id: string; width: number; height: number }
  | { kind: "element.rotateBy"; id: string; degrees: number }
  | { kind: "element.scaleBy"; id: string; factor: number }
  | { kind: "element.matchDimensions"; id: string; referenceId: string }
  | { kind: "element.delete"; id: string; relationships: "detach" | "cascade" | "reject" }
  | { kind: "connection.create"; id: string; arrowId: string; start: End; end: End; semantic?: RelationshipSemantics }
  | { kind: "connection.reconnect"; id: string; end: "start" | "end"; target: End }
  | { kind: "connection.remove"; id: string }
  | { kind: "connection.setSemantics"; id: string; semantic: RelationshipSemantics | null }
  | { kind: "frame.setMembers"; id: string; memberIds: readonly string[] }
  | { kind: "frame.group"; id: string; name: string; memberIds: readonly string[] }
  | { kind: "elements.align"; ids: readonly string[]; mode: AlignMode }
  | { kind: "elements.distribute"; ids: readonly string[]; mode: DistributeMode };

export interface ChangeSet {
  elementIds: string[];
  connectionIds: string[];
}
export type ApplyResult =
  | { ok: true; document: DiagramDocument; changes: ChangeSet; legacyIssues?: DiagramIssue[] }
  | { ok: false; errors: DiagramIssue[] };

const fields = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
const id = (value: unknown): value is string => typeof value === "string" && !!value.trim();
const number = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const positive = (value: unknown) => number(value) && value > 0;
const point = (value: unknown) => number(fields(value).x) && number(fields(value).y);
const choice = (value: unknown, values: readonly string[]) => typeof value === "string" && values.includes(value);
const within = (value: unknown, min: number, max: number) => number(value) && value >= min && value <= max;
const points = (value: unknown) => Array.isArray(value) && value.length <= MAX_STROKE_POINTS && value.every(point);
const allowedFields = (value: unknown, checks: Record<string, (value: unknown) => boolean>) =>
  jsonObject(value) && Object.entries(value).every(([key, item]) => Object.hasOwn(checks, key) && checks[key](item));
const color = (value: unknown) => typeof value === "string" && value.length <= 128 &&
  /^(?:#[a-f\d]{3,8}|[a-z]+|(?:rgba?|hsla?)\([\d.,%+\- /]+\))$/i.test(value);
const stylePatch = (value: unknown) => allowedFields(value, {
  strokeColor: color, backgroundColor: color, strokeWidth: value => within(value, 0, 100),
  opacity: value => within(value, 0, 1), fillStyle: value => choice(value, ["solid", "hachure"]),
  fontSize: value => within(value, 1, 512), fontFamily: value => typeof value === "string" && value.length <= 256,
  textAlign: value => choice(value, ["left", "center", "right"]), cornerRadius: value => within(value, 0, 10000),
});
const boundsPatch = (value: unknown) => allowedFields(value, { x: number, y: number, width: positive, height: positive });

function primitiveInput(value: unknown) {
  const primitive = fields(value);
  if (primitive.type === "line") return point(primitive.start) && point(primitive.end) && !equalJson(primitive.start, primitive.end);
  if (primitive.type === "freedraw") return points(primitive.points) && Array.isArray(primitive.points) && primitive.points.length >= 2;
  const bounds = fields(primitive.bounds);
  return choice(primitive.type, ["rectangle", "ellipse", "diamond", "rhombus", "frame", "text"]) &&
    point(bounds) && positive(bounds.width) && positive(bounds.height) && optionalString(primitive.text);
}
const ids = (value: unknown): value is string[] => Array.isArray(value) && value.length <= 1000 && value.every(id);
const optionalString = (value: unknown) => value === undefined || typeof value === "string";
const optionalProperties = (value: unknown) => value === undefined || jsonObject(value);
const endpoint = (value: unknown) => {
  const end = fields(value);
  return end.elementId === undefined ? point(end.point) : id(end.elementId) && (end.point === undefined || point(end.point));
};
function placement(value: unknown) {
  const p = fields(value);
  if (p.kind === "absolute") return point(p.point);
  if (p.kind === "between") return id(p.from) && id(p.to) && p.from !== p.to;
  return p.kind === "relative" && id(p.anchorId) &&
    ["right", "left", "above", "below"].includes(String(p.side)) &&
    (p.gap === undefined || number(p.gap) && p.gap >= 0);
}
function semantics(value: unknown, relationship: boolean) {
  if (value === null) return true;
  if (!jsonObject(value) || !optionalProperties(value.metadata)) return false;
  return relationship ? optionalString(value.kind) &&
    (value.direction === undefined || ["forward", "bidirectional", "undirected"].includes(String(value.direction)))
    : optionalString(value.responsibility);
}

function isOperation(value: unknown): value is DiagramOperation {
  const op = fields(value);
  switch (op.kind) {
    case "element.style": return ids(op.ids) && stylePatch(op.style);
    case "elements.translate": return ids(op.ids) && point(op.delta);
    case "elements.rotate": return ids(op.ids) && point(op.pivot) && number(op.degrees);
    case "elements.order": return ids(op.ids) && choice(op.direction, ["forward", "backward"]);
    case "elements.duplicate": return ids(op.ids) && id(op.idPrefix);
    case "document.import": return id(op.idPrefix) && (Array.isArray(op.source) || Array.isArray(fields(op.source).elements));
    case "component.create": {
      const c = fields(op.component);
      return id(c.id) && id(c.technology) && optionalString(c.name) && optionalProperties(c.properties) && placement(c.placement);
    }
    case "elements.align": return ids(op.ids) && ["left", "center-x", "right", "top", "center-y", "bottom"].includes(String(op.mode));
    case "elements.distribute": return ids(op.ids) && (op.mode === "horizontal" || op.mode === "vertical");
  }
  if (!id(op.id)) return false;
  switch (op.kind) {
    case "primitive.create": return primitiveInput(op.primitive) && (op.style === undefined || stylePatch(op.style));
    case "element.bounds": return boundsPatch(op.bounds);
    case "element.resizeHandle": return choice(op.handle, ["n", "ne", "e", "se", "s", "sw", "w", "nw"]) && point(op.delta);
    case "line.endpoint": return choice(op.end, ["start", "end"]) && point(op.point);
    case "connector.presentation": return allowedFields(op.presentation, {
      routing: value => choice(value, ["orthogonal", "straight", "curved"]),
      startArrow: value => typeof value === "boolean",
      lineStyle: value => choice(value, ["solid", "dashed", "dotted"]), waypoints: points,
    });
    case "component.replaceTechnology": return id(op.technology) && optionalProperties(op.properties);
    case "component.setProperties": return jsonObject(op.properties);
    case "element.rename": return typeof op.name === "string";
    case "element.setSemantics": return semantics(op.semantic, false);
    case "element.move": return placement(op.placement);
    case "element.resize": return positive(op.width) && positive(op.height);
    case "element.rotateBy": return number(op.degrees);
    case "element.scaleBy": return positive(op.factor);
    case "element.matchDimensions": return id(op.referenceId);
    case "element.delete": return ["detach", "cascade", "reject"].includes(String(op.relationships));
    case "connection.create": return id(op.arrowId) && endpoint(op.start) && endpoint(op.end) &&
      (op.semantic === undefined || op.semantic !== null && semantics(op.semantic, true));
    case "connection.reconnect": return (op.end === "start" || op.end === "end") && endpoint(op.target);
    case "connection.remove": return true;
    case "connection.setSemantics": return semantics(op.semantic, true);
    case "frame.setMembers": return ids(op.memberIds);
    case "frame.group": return typeof op.name === "string" && ids(op.memberIds) && op.memberIds.length > 0;
    default: return false;
  }
}

class Rejection extends Error {
  constructor(readonly code: string, readonly path: string, message: string, readonly entityId?: string) {
    super(message);
  }
}

function reject(code: string, path: string, message: string, entityId?: string): never {
  throw new Rejection(code, path, message, entityId);
}

const baseElement = { angle: 0, isSelected: false, isDeleted: false, version: 0, versionNonce: 0 };

function findElement(document: DiagramDocument, id: string): DrawElement {
  const element = document.elements.find(element => element.id === id && !element.isDeleted);
  if (!element) reject("missing-element", "id", "No live element with this ID.", id);
  return element;
}

function editable(document: DiagramDocument, id: string): DrawElement {
  const element = findElement(document, id);
  if (element.type === "opaque") reject("unsupported-element", "id", "This element is preserved but cannot be edited.", id);
  return element;
}

function findConnection(document: DiagramDocument, id: string): Connection {
  const connection = document.connections.find(connection => connection.id === id && !connection.isDeleted);
  if (!connection) reject("missing-connection", "id", "No live connection with this ID.", id);
  return connection;
}

function availableId(document: DiagramDocument, id: string) {
  if (document.elements.some(el => el.id === id) || document.connections.some(conn => conn.id === id)) {
    reject("id-in-use", "id", "This ID already exists, including deleted records.", id);
  }
}

function overlaps(a: Box, b: Box) {
  return a.x < b.x + b.width && a.x + a.width > b.x &&
    a.y < b.y + b.height && a.y + a.height > b.y;
}

function placed(document: DiagramDocument, intent: Placement, bounds: Box, avoidCollisions: boolean): Point {
  if (intent.kind === "absolute") return intent.point;
  let x: number, y: number;
  if (intent.kind === "between") {
    const a = findElement(document, intent.from), b = findElement(document, intent.to);
    x = (a.x + a.width / 2 + b.x + b.width / 2 - bounds.width) / 2;
    y = (a.y + a.height / 2 + b.y + b.height / 2 - bounds.height) / 2;
  } else {
    const anchor = findElement(document, intent.anchorId);
    const gap = intent.gap ?? 32;
    x = anchor.x + (anchor.width - bounds.width) / 2;
    y = anchor.y + (anchor.height - bounds.height) / 2;
    if (intent.side === "left") x = anchor.x - gap - bounds.width;
    if (intent.side === "right") x = anchor.x + anchor.width + gap;
    if (intent.side === "above") y = anchor.y - gap - bounds.height;
    if (intent.side === "below") y = anchor.y + anchor.height + gap;
  }
  if (!avoidCollisions) return { x, y };
  const obstacles = document.elements.filter(el => !el.isDeleted && el.type !== "arrow" && el.type !== "line" && el.type !== "frame");
  for (let attempt = 0; attempt < 25; attempt++) {
    const step = Math.ceil(attempt / 2) * (bounds.height + 24);
    const candidate = { ...bounds, x, y: y + (attempt % 2 ? step : -step) };
    if (!obstacles.some(el => overlaps(candidate, bboxOf(el)))) return { x, y: candidate.y };
  }
  return reject("placement-blocked", "placement", "No free space found near the requested location.");
}

function target(document: DiagramDocument, end: End, toward?: Point) {
  if (!("elementId" in end)) return { point: end.point };
  const element = findElement(document, end.elementId);
  if (element.type === "arrow" || element.type === "line" || element.type === "opaque") {
    reject("invalid-endpoint", "endpoint", "Choose a connectable shape or a free point.", element.id);
  }
  return { elementId: element.id, point: end.point ?? resolveAnchor(element, { toward }) };
}

function replaceElement(document: DiagramDocument, element: DrawElement): DiagramDocument {
  return { ...document, elements: document.elements.map(current => current.id === element.id ? element : current) };
}

function replaceConnection(document: DiagramDocument, connection: Connection): DiagramDocument {
  return { ...document, connections: document.connections.map(current => current.id === connection.id ? connection : current) };
}

function removeConnection(document: DiagramDocument, connection: Connection): DiagramDocument {
  return {
    ...replaceConnection(document, { ...connection, isDeleted: true }),
    elements: document.elements.map(element => {
      if (element.id === connection.arrowElementId) return { ...element, isDeleted: true };
      if (element.type === "frame" && element.children.includes(connection.arrowElementId)) {
        return { ...element, children: element.children.filter(id => id !== connection.arrowElementId) };
      }
      return element.connectionIds.includes(connection.id)
        ? { ...element, connectionIds: element.connectionIds.filter(id => id !== connection.id) }
        : element;
    }),
  };
}

function resize(element: DrawElement, width: number, height: number): DrawElement {
  if (element.type === "arrow" || element.type === "line" || element.type === "freedraw") {
    reject("unsupported-transform", "size", "This primitive requires a geometry-specific operation.", element.id);
  }
  if (!positive(width) || !positive(height)) reject("geometry", "size", "Dimensions must be finite and positive.", element.id);
  return { ...element, width, height };
}

function pointsBounds(points: readonly Point[]): Box {
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (const { x, y } of points) {
    left = Math.min(left, x); top = Math.min(top, y);
    right = Math.max(right, x); bottom = Math.max(bottom, y);
  }
  return { x: left, y: top, width: right - left, height: bottom - top };
}

function allocateIds(document: DiagramDocument, prefix: string) {
  const used = new Set([...document.elements, ...document.connections].map(entity => entity.id));
  let index = 0;
  return () => {
    let next: string;
    do next = prefix + ":" + ++index; while (used.has(next));
    used.add(next);
    return next;
  };
}

function primitiveElement(id: string, primitive: Primitive, appearance?: StylePatch): DrawElement {
  const common = { ...baseElement, id, connectionIds: [], style: { ...defaultStyle, ...appearance } };
  if (primitive.type === "line") return { ...common, ...pointsBounds([primitive.start, primitive.end]),
    type: "line", startPoint: primitive.start, endPoint: primitive.end };
  if (primitive.type === "freedraw") return { ...common, ...pointsBounds(primitive.points), type: "freedraw", points: primitive.points };
  const { x, y, width, height } = primitive.bounds;
  const base = { ...common, x, y, width, height, text: primitive.text };
  if (primitive.type === "frame") return { ...base, type: "frame", children: [] };
  if (primitive.type === "text") return { ...base, type: "text", text: primitive.text ?? "" };
  return { ...base, type: primitive.type };
}

function resizeFromHandle(element: DrawElement, handle: ResizeDirectionKind, delta: Point): Box {
  if (element.type === "icon") return resizeWithAspect(bboxOf(element), handle, delta.x, delta.y);
  const west = handle.includes("w"), east = handle.includes("e");
  const north = handle.includes("n"), south = handle.includes("s");
  const width = west || east ? Math.max(5, element.width + delta.x * (west ? -1 : 1)) : element.width;
  const height = north || south ? Math.max(5, element.height + delta.y * (north ? -1 : 1)) : element.height;
  return { x: element.x + (west ? element.width - width : 0),
    y: element.y + (north ? element.height - height : 0), width, height };
}

function rotateSelection(document: DiagramDocument, ids: readonly string[], pivot: Point, degrees: number) {
  const selected = new Set(ids);
  const attached = new Set(document.connections.filter(c => !c.isDeleted && (c.startElementId || c.endElementId)).map(c => c.arrowElementId));
  const angle = degrees % 360 * Math.PI / 180;
  const sin = Math.sin(angle), cos = Math.cos(angle);
  return document.elements.map(element => {
    if (!selected.has(element.id) || element.isDeleted || attached.has(element.id) || !angle) return element;
    const dx = element.x + element.width / 2 - pivot.x, dy = element.y + element.height / 2 - pivot.y;
    const x = pivot.x + dx * cos - dy * sin - element.width / 2;
    const y = pivot.y + dx * sin + dy * cos - element.height / 2;
    const shifted = moveWithFrames([element], new Map([[element.id, { x: x - element.x, y: y - element.y }]]))[0];
    return { ...shifted, angle: (element.angle + angle) % (2 * Math.PI) };
  });
}

function duplicateSelection(document: DiagramDocument, ids: readonly string[], prefix: string) {
  const selected = new Set(ids);
  for (const id of ids) {
    if (editable(document, id).type !== "frame") continue;
    for (const child of frameDescendants([...document.elements], id)) {
      if (document.elements.some(el => el.id === child && !el.isDeleted)) {
        editable(document, child);
        selected.add(child);
      }
    }
  }
  for (const link of document.connections) {
    if (!link.isDeleted && link.startElementId && link.endElementId &&
      selected.has(link.startElementId) && selected.has(link.endElementId)) selected.add(link.arrowElementId);
  }
  const result = duplicateElements([...document.elements], [...document.connections], [...selected], allocateIds(document, prefix));
  const original = new Map(document.elements.map(el => [el.id, el]));
  return { ...document, connections: result.connections, elements: result.elements.map(el => {
    const source = original.get(el.id);
    return el.isSelected === (source?.isSelected ?? false) ? el : { ...el, isSelected: source?.isSelected ?? false };
  }) };
}

function importDocument(document: DiagramDocument, source: Json, prefix: string): DiagramDocument {
  const decoded = decodeDiagram(source);
  if (decoded.diagnostics.length || decoded.document.elements.some(el => el.type === "opaque")) {
    reject("unsupported-import", "source", "This import contains unsupported records that cannot be remapped safely.");
  }
  const elements = decoded.document.elements.filter(el => !el.isDeleted);
  const ids = new Set(elements.map(el => el.id));
  const connections = decoded.document.connections.filter(c => !c.isDeleted && ids.has(c.arrowElementId));
  if (ids.size !== elements.length || new Set(connections.map(c => c.id)).size !== connections.length) {
    reject("duplicate-import-id", "source", "The import contains duplicate IDs.");
  }
  const allocate = allocateIds(document, prefix);
  const imported = remapImportIds(elements, connections, allocate);
  const linked = new Set(imported.connections.map(c => c.arrowElementId));
  for (const el of imported.elements) {
    if (el.type !== "arrow" || linked.has(el.id)) continue;
    imported.connections.push({ id: el.connectionId, arrowElementId: el.id, version: 0, versionNonce: 0, isDeleted: false });
  }
  return { ...document, elements: [...document.elements, ...imported.elements],
    connections: [...document.connections, ...imported.connections] };
}

function execute(document: DiagramDocument, op: DiagramOperation, catalog: ComponentCatalog): DiagramDocument {
  switch (op.kind) {
    case "primitive.create":
      availableId(document, op.id);
      return { ...document, elements: [...document.elements, primitiveElement(op.id, op.primitive, op.style)] };
    case "element.style": {
      for (const id of op.ids) editable(document, id);
      const selected = new Set(op.ids);
      return { ...document, elements: document.elements.map(el => selected.has(el.id) ? { ...el, style: { ...el.style, ...op.style } } : el) };
    }
    case "elements.translate":
      for (const id of op.ids) editable(document, id);
      return { ...document, elements: moveWithFrames([...document.elements], new Map(op.ids.map(id => [id, op.delta]))) };
    case "elements.rotate":
      for (const id of op.ids) editable(document, id);
      return { ...document, elements: rotateSelection(document, op.ids, op.pivot, op.degrees) };
    case "element.bounds": {
      const el = editable(document, op.id);
      const x = op.bounds.x ?? el.x, y = op.bounds.y ?? el.y;
      const width = op.bounds.width ?? el.width, height = op.bounds.height ?? el.height;
      if (el.type === "freedraw") {
        const sx = el.width ? width / el.width : 1, sy = el.height ? height / el.height : 1;
        return replaceElement(document, { ...el, x, y, width, height,
          points: el.points.map(point => ({ x: x + (point.x - el.x) * sx, y: y + (point.y - el.y) * sy })) });
      }
      if (op.bounds.width === undefined && op.bounds.height === undefined) {
        return { ...document, elements: moveWithFrames([...document.elements], new Map([[el.id, { x: x - el.x, y: y - el.y }]])) };
      }
      return replaceElement(document, { ...resize(el, width, height), x, y });
    }
    case "element.resizeHandle": {
      const el = editable(document, op.id);
      const bounds = resizeFromHandle(el, op.handle, op.delta);
      return replaceElement(document, { ...resize(el, bounds.width, bounds.height), ...bounds });
    }
    case "line.endpoint": {
      const el = editable(document, op.id);
      if (el.type !== "line") reject("not-line", "id", "Expected a straight line.", op.id);
      const startPoint = op.end === "start" ? op.point : el.startPoint;
      const endPoint = op.end === "end" ? op.point : el.endPoint;
      return replaceElement(document, { ...el, ...pointsBounds([startPoint, endPoint]), startPoint, endPoint });
    }
    case "connector.presentation": {
      const el = editable(document, op.id);
      if (el.type === "arrow") return replaceElement(document, { ...el, ...op.presentation });
      if (el.type === "line" && Object.keys(op.presentation).every(key => key === "lineStyle")) {
        return replaceElement(document, { ...el, lineStyle: op.presentation.lineStyle ?? el.lineStyle });
      }
      return reject("invalid-presentation", "presentation", "This presentation requires a connector.", op.id);
    }
    case "elements.order":
      for (const id of op.ids) editable(document, id);
      return { ...document, elements: (op.direction === "forward" ? bringForward : sendBackward)([...document.elements], [...op.ids]) };
    case "elements.duplicate": return duplicateSelection(document, op.ids, op.idPrefix);
    case "document.import": return importDocument(document, op.source, op.idPrefix);
    case "component.create": {
      const c = op.component;
      availableId(document, c.id);
      const definition = catalog.get(c.technology);
      if (!definition) reject("unknown-technology", "technology", "Technology is absent from this catalog.", c.technology);
      const bounds = { x: 0, y: 0, width: 104, height: 124 };
      const element: DrawElement = { ...baseElement, connectionIds: [], ...bounds, ...placed(document, c.placement, bounds, true),
        id: c.id, type: "icon", icon: c.technology, text: c.name ?? definition.name, properties: c.properties,
        style: { ...defaultStyle, backgroundColor: "transparent", fillStyle: "solid", strokeColor: definition.artwork?.brandColor ?? "#334155" } };
      return { ...document, elements: [...document.elements, element] };
    }
    case "component.replaceTechnology": {
      const element = editable(document, op.id);
      if (!catalog.get(op.technology)) reject("unknown-technology", "technology", "Technology is absent from this catalog.", op.technology);
      if (element.type === "icon") return replaceElement(document, {
        ...element, icon: op.technology, componentId: undefined, properties: op.properties ?? element.properties,
      });
      return replaceElement(document, { ...element, componentId: op.technology, properties: op.properties ?? element.properties });
    }
    case "component.setProperties":
      return replaceElement(document, { ...editable(document, op.id), properties: op.properties });
    case "element.rename": return replaceElement(document, { ...editable(document, op.id), text: op.name });
    case "element.setSemantics":
      return replaceElement(document, { ...editable(document, op.id), semantic: op.semantic ?? undefined });
    case "element.move": {
      const el = editable(document, op.id);
      const to = placed(document, op.placement, el, false);
      return { ...document, elements: moveWithFrames([...document.elements],
        new Map([[el.id, { x: to.x - el.x, y: to.y - el.y }]])) };
    }
    case "element.resize": return replaceElement(document, resize(editable(document, op.id), op.width, op.height));
    case "element.scaleBy": {
      const el = editable(document, op.id);
      return replaceElement(document, resize(el, el.width * op.factor, el.height * op.factor));
    }
    case "element.matchDimensions": {
      const source = findElement(document, op.referenceId);
      return replaceElement(document, resize(editable(document, op.id), source.width, source.height));
    }
    case "element.rotateBy": {
      const el = editable(document, op.id);
      return replaceElement(document, { ...el, angle: (el.angle + (op.degrees % 360) * Math.PI / 180) % (2 * Math.PI) });
    }
    case "element.delete": {
      const element = editable(document, op.id);
      if (element.type === "arrow") {
        const connection = document.connections.find(c => !c.isDeleted && c.arrowElementId === element.id);
        if (connection) return removeConnection(document, connection);
      }
      const incident = document.connections.filter(c => !c.isDeleted && (c.startElementId === op.id || c.endElementId === op.id));
      if (incident.length && op.relationships === "reject") {
        reject("element-connected", "relationships", "Choose detach or cascade for incident connections.", op.id);
      }
      let next = document;
      for (const connection of incident) {
        if (op.relationships === "cascade") next = removeConnection(next, connection);
        else {
          const arrow = findElement(next, connection.arrowElementId);
          if (arrow.type !== "arrow") reject("connection-arrow", "arrowElementId", "Expected an arrow.", connection.id);
          if (connection.startElementId === op.id) next = reconnect(next, connection.id, "start",
            { point: resolveAnchor(element, { side: arrow.startSide, toward: arrow.endPoint }) });
          if (connection.endElementId === op.id) next = reconnect(next, connection.id, "end",
            { point: resolveAnchor(element, { side: arrow.endSide, toward: arrow.startPoint }) });
        }
      }
      return { ...next, elements: next.elements.map(el => el.id === op.id ? { ...el, isDeleted: true } :
        el.type === "frame" && el.children.includes(op.id) ? { ...el, children: el.children.filter(id => id !== op.id) } : el) };
    }
    case "connection.create": {
      availableId(document, op.id);
      availableId(document, op.arrowId);
      if (op.id === op.arrowId) reject("id-in-use", "arrowId", "Arrow and connection IDs must differ.", op.id);
      const start = target(document, op.start, target(document, op.end).point), end = target(document, op.end, start.point);
      const a = start.point, b = end.point;
      const arrow: ArrowElement = { ...baseElement, connectionIds: [], type: "arrow", id: op.arrowId, connectionId: op.id,
        style: { ...defaultStyle }, x: Math.min(a.x, b.x), y: Math.min(a.y, b.y),
        width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y), startPoint: a, endPoint: b,
        startSide: null, endSide: null, direction: a.x <= b.x ? "right" : "left" };
      let next: DiagramDocument = { ...document, elements: [...document.elements, arrow],
        connections: [...document.connections, { id: op.id, arrowElementId: arrow.id, isDeleted: false,
          version: 0, versionNonce: 0, semantic: op.semantic }] };
      next = reconnect(next, op.id, "start", op.start);
      return reconnect(next, op.id, "end", op.end);
    }
    case "connection.reconnect": return reconnect(document, op.id, op.end, op.target);
    case "connection.remove": return removeConnection(document, findConnection(document, op.id));
    case "connection.setSemantics":
      return replaceConnection(document, { ...findConnection(document, op.id), semantic: op.semantic ?? undefined });
    case "frame.setMembers": {
      const frame = editable(document, op.id);
      if (frame.type !== "frame") reject("not-frame", "id", "Membership applies to frames.", op.id);
      return replaceElement(document, { ...frame, children: [...op.memberIds] });
    }
    case "frame.group": {
      availableId(document, op.id);
      for (const id of op.memberIds) editable(document, id);
      if (new Set(op.memberIds).size !== op.memberIds.length) reject("invalid-member", "memberIds", "Repeated member.");
      const result = wrapInFrame([...document.elements], [...op.memberIds], op.name, () => op.id);
      return { ...document, elements: result.elements };
    }
    case "elements.align":
      for (const id of op.ids) editable(document, id);
      return { ...document, elements: alignElements([...document.elements], [...op.ids], op.mode) };
    case "elements.distribute":
      for (const id of op.ids) editable(document, id);
      return { ...document, elements: distributeElements([...document.elements], [...op.ids], op.mode) };
  }
}

function reconnect(document: DiagramDocument, id: string, end: "start" | "end", endpoint: End): DiagramDocument {
  const connection = findConnection(document, id);
  const arrow = findElement(document, connection.arrowElementId);
  if (arrow.type !== "arrow") reject("connection-arrow", "arrowElementId", "Expected an arrow.", id);
  const toward = end === "start" ? arrow.endPoint : arrow.startPoint;
  const changed = reassignEndpoint(arrow, connection, end, target(document, endpoint, toward), [...document.elements]);
  const retained = new Set([changed.connection.startElementId, changed.connection.endElementId]);
  const patches = changed.shapePatches.filter(patch => patch.add || !retained.has(patch.id));
  return { ...replaceConnection(document, changed.connection),
    elements: applyShapePatches(document.elements.map(el => el.id === arrow.id ? changed.arrow : el), patches) };
}

export type GesturePreviewOperation = Extract<DiagramOperation, { kind: "elements.translate" | "elements.rotate" |
  "element.resizeHandle" | "line.endpoint" | "connection.reconnect" | "connector.presentation" }>;

export function previewGesture(document: DiagramDocument, operation: GesturePreviewOperation): DiagramDocument {
  try {
    return execute(document, operation, componentCatalog);
  } catch (error) {
    if (error instanceof Rejection) return document;
    throw error;
  }
}

function changedIds<T extends { id: string }>(before: readonly T[], after: readonly T[]) {
  const originals = new Map(before.map(item => [item.id, item]));
  const idsAfter = new Set(after.map(item => item.id));
  const commonBefore = before.filter(item => idsAfter.has(item.id));
  const commonAfter = after.filter(item => originals.has(item.id));
  const changes = new Set(commonAfter.filter((item, index) => item.id !== commonBefore[index]?.id).map(item => item.id));
  for (const item of after) {
    if (originals.get(item.id) !== item && !equalJson(originals.get(item.id), item)) changes.add(item.id);
    originals.delete(item.id);
  }
  for (const id of originals.keys()) changes.add(id);
  return [...changes];
}

export function applyBatch(base: DiagramDocument, operations: readonly DiagramOperation[],
  catalog: ComponentCatalog = componentCatalog): ApplyResult {
  if (!Array.isArray(operations) || operations.length > 1000) {
    return { ok: false, errors: [{ code: "invalid-batch", path: "operations", message: "Expected at most 1000 operations." }] };
  }
  let next = base;
  for (let index = 0; index < operations.length; index++) {
    const operation = operations[index];
    // Clone accepted JSON data so later caller edits cannot alter the applied document.
    if (!isJson(operation) || !isOperation(operation)) {
      return { ok: false, errors: [{ code: "invalid-operation", operationIndex: index,
        path: "operations." + index, message: "Operation payload is invalid." }] };
    }
    try {
      next = execute(next, structuredClone(operation), catalog);
    } catch (error) {
      if (!(error instanceof Rejection)) throw error;
      return { ok: false, errors: [{ code: error.code, path: error.path, message: error.message,
        entityId: error.entityId, operationIndex: index }] };
    }
  }
  const legacyIssues = validateDocument(base, catalog);
  const errors = next === base ? [] : additionalIssues(legacyIssues, validateDocument(next, catalog));
  if (errors.length) return { ok: false, errors };
  return { ok: true, document: next, legacyIssues, changes: {
    elementIds: changedIds(base.elements, next.elements),
    connectionIds: changedIds(base.connections, next.connections),
  } };
}


/** Preserve the editor's delete policy for selections and their relationships. */
export function deleteSelectionOperations(document: Pick<DiagramDocument, "elements" | "connections">,
  ids: readonly string[]): DiagramOperation[] {
  const selected = new Set(ids);
  const operations: DiagramOperation[] = [];
  const removableArrows = new Set<string>();
  for (const connection of document.connections) {
    if (connection.isDeleted || !selected.has(connection.startElementId ?? "") ||
      !selected.has(connection.endElementId ?? "")) continue;
    operations.push({ kind: "connection.remove", id: connection.id });
    removableArrows.add(connection.arrowElementId);
  }
  for (const element of document.elements) {
    if (element.isDeleted || !selected.has(element.id) || removableArrows.has(element.id)) continue;
    operations.push({ kind: "element.delete", id: element.id, relationships: "detach" });
  }
  return operations;
}

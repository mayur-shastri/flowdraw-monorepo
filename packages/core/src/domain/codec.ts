import { defaultStyle, type Connection, type DiagramDocument, type DrawElement, type ElementStyle,
  type Json, type JsonObject, type Point } from "./model.js";

export interface DiagramIssue {
  code: string;
  path: string;
  message: string;
  entityId?: string;
  operationIndex?: number;
}

export function isJson(value: unknown, depth = 0): value is Json {
  if (value === null || typeof value === "string" || typeof value === "boolean") return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (depth >= 32 || typeof value !== "object") return false;
  if (Array.isArray(value)) return value.every(item => isJson(item, depth + 1));
  if (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null) return false;
  return Object.entries(value).every(([key, item]) =>
    key !== "__proto__" && key !== "constructor" && key !== "prototype" && isJson(item, depth + 1));
}

export function jsonObject(value: unknown): value is JsonObject {
  return value !== null && !Array.isArray(value) && typeof value === "object" && isJson(value);
}

const finite = (value: unknown, fallback = 0) =>
  typeof value === "number" && Number.isFinite(value) ? value : fallback;
const string = (value: unknown) => typeof value === "string" ? value : undefined;
const strings = (value: unknown) => Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
const revision = (value: unknown) => typeof value === "string" ? finite(Date.parse(value)) : finite(value);
const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
const point = (value: unknown): value is Point => {
  const p = record(value);
  return Number.isFinite(p.x) && Number.isFinite(p.y);
};
const side = (value: unknown) =>
  value === "top" || value === "bottom" || value === "left" || value === "right" ? value : null;

export const primitiveKinds = ["rectangle", "ellipse", "diamond", "rhombus", "text", "line", "arrow", "freedraw", "icon", "frame"] as const;
const known = new Set<string>(primitiveKinds);

function normalizeStyle(value: unknown): ElementStyle {
  const style = record(value);
  return {
    ...style,
    strokeColor: string(style.strokeColor) ?? defaultStyle.strokeColor,
    backgroundColor: string(style.backgroundColor) ?? defaultStyle.backgroundColor,
    strokeWidth: Math.max(0, finite(style.strokeWidth, defaultStyle.strokeWidth)),
    opacity: Math.min(1, Math.max(0, finite(style.opacity, defaultStyle.opacity))),
    fillStyle: style.fillStyle === "solid" ? "solid" : defaultStyle.fillStyle,
  };
}

export function normalizeElement(value: unknown): DrawElement | null {
  const el = record(value);
  const { id, type } = el;
  if (typeof id !== "string" || typeof type !== "string") return null;
  if (type === "selection" || type === "selection-outline" || type === "eraser") return null;
  const x = finite(el.x), y = finite(el.y), width = Math.max(0, finite(el.width)), height = Math.max(0, finite(el.height));
  const base = {
    ...el, id, x, y, width, height, angle: finite(el.angle),
    text: string(el.text), style: normalizeStyle(el.style),
    version: revision(el.version), versionNonce: revision(el.versionNonce),
    isDeleted: el.isDeleted === true, isSelected: false, connectionIds: strings(el.connectionIds),
    componentId: string(el.componentId),
    properties: jsonObject(el.properties) ? el.properties : undefined,
    semantic: jsonObject(el.semantic) ? el.semantic : undefined,
  };
  const startPoint = point(el.startPoint) ? el.startPoint : { x, y };
  const endPoint = point(el.endPoint) ? el.endPoint : { x: x + width, y: y + height };
  switch (type) {
    case "rectangle": case "ellipse": case "diamond": case "rhombus":
      return { ...base, type };
    case "text": return { ...base, type, text: base.text ?? "" };
    case "freedraw": return { ...base, type, points: Array.isArray(el.points) ? el.points.filter(point) : [] };
    case "icon": return { ...base, type, icon: string(el.icon) ?? "" };
    case "frame": return { ...base, type, children: strings(el.children) };
    case "line": return { ...base, type, startPoint, endPoint };
    case "arrow":
      return { ...base, type, startPoint, endPoint, connectionId: string(el.connectionId) ?? "",
        startSide: side(el.startSide), endSide: side(el.endSide),
        waypoints: Array.isArray(el.waypoints) ? el.waypoints.filter(point) : undefined,
        direction: el.direction === "up" || el.direction === "down" || el.direction === "left" ? el.direction : "right" };
    default: {
      const wrapped = type === "opaque" && typeof el.sourceType === "string" && jsonObject(el.source);
      const source = wrapped ? el.source : value;
      if (!jsonObject(source)) return null;
      return { ...base, type: "opaque", sourceType: wrapped ? String(el.sourceType) : type, source };
    }
  }
}

export function normalizeConnection(value: unknown): Connection | null {
  const conn = record(value);
  if (typeof conn.id !== "string") return null;
  const direction = record(conn.semantic).direction;
  return {
    ...conn, id: conn.id, arrowElementId: string(conn.arrowElementId) ?? "",
    startElementId: string(conn.startElementId), endElementId: string(conn.endElementId),
    ...(jsonObject(conn.semantic) ? { semantic: { ...conn.semantic,
      direction: direction === "forward" || direction === "bidirectional" || direction === "undirected" ? direction : undefined } } : {}),
    version: revision(conn.version), versionNonce: revision(conn.versionNonce), isDeleted: conn.isDeleted === true,
  };
}

export function decodeDiagram(input: unknown): { document: DiagramDocument; diagnostics: DiagramIssue[] } {
  const raw = Array.isArray(input) ? { elements: input } : record(input);
  const diagnostics: DiagramIssue[] = [];
  if (!Array.isArray(input) && (raw.schemaVersion !== undefined && raw.schemaVersion !== 1 ||
    raw.version !== undefined && raw.app === "flowdraw" && raw.version !== 1)) {
    diagnostics.push({ code: "unsupported-version", path: "version", message: "Open this file in a version that supports its format." });
  }
  function decode<T>(field: string, decoder: (value: unknown) => T | null): T[] {
    const entries = record(raw)[field];
    if (entries == null) return [];
    if (!Array.isArray(entries)) {
      diagnostics.push({ code: "invalid-array", path: field, message: "Expected an array." });
      return [];
    }
    return entries.flatMap((entry, index) => {
      const item = decoder(entry);
      if (item) return [item];
      diagnostics.push({ code: "unreadable-record", path: field + "." + index,
        message: "This record cannot be safely edited." });
      return [];
    });
  }
  return { document: { schemaVersion: 1, title: string(raw.title) ?? "Untitled",
    elements: decode("elements", normalizeElement), connections: decode("connections", normalizeConnection) }, diagnostics };
}

export function encodeElement(element: DrawElement): object {
  if (element.type === "opaque") {
    return element.source;
  }
  const { isSelected: _selected, isMarkedForDeletion: _erasing, ...stored } = element;
  return stored;
}

export function encodeDiagram(document: DiagramDocument) {
  return { title: document.title, elements: document.elements.map(encodeElement), connections: document.connections };
}

export function parseSnapshotWrite(value: unknown) {
  const input = record(value);
  const title = string(input.updatedTitle)?.trim();
  const elements: unknown = input.updatedElements, connections: unknown = input.updatedConnections;
  if (!title || !Array.isArray(elements) || !Array.isArray(connections) ||
    !elements.every((item): item is JsonObject => jsonObject(item) && typeof item.id === "string" && typeof item.type === "string") ||
    !connections.every((item): item is JsonObject => jsonObject(item) && typeof item.id === "string")) return null;
  return { title, elements, connections };
}

export function isSupportedPrimitive(type: string): boolean {
  return known.has(type);
}

export function equalJson(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  if (Array.isArray(left) || Array.isArray(right)) {
    return Array.isArray(left) && Array.isArray(right) &&
      left.length === right.length && left.every((value, index) => equalJson(value, right[index]));
  }
  if (!left || !right || typeof left !== "object" || typeof right !== "object") return false;
  const a = record(left), b = record(right);
  const keys = Object.keys(a).filter(key => a[key] !== undefined);
  return keys.length === Object.keys(b).filter(key => b[key] !== undefined).length &&
    keys.every(key => Object.hasOwn(b, key) && equalJson(a[key], b[key]));
}

/** Legacy clients may omit records that they are unable to render or edit. */
export function preservesUnsupportedRecords(
  storedElements: unknown, storedConnections: unknown,
  nextElements: readonly JsonObject[], nextConnections: readonly JsonObject[],
): boolean {
  const elementsById = new Map(nextElements.map(element => [element.id, element]));
  const connectionsById = new Map(nextConnections.map(connection => [connection.id, connection]));
  return (!Array.isArray(storedElements) || storedElements.every(value => {
    const stored = record(value);
    if (stored.type === "selection-outline") return true;
    if (typeof stored.id !== "string" || typeof stored.type !== "string") return false;
    if (isSupportedPrimitive(stored.type)) return true;
    const incoming = elementsById.get(stored.id);
    return !!incoming && equalJson(stored, incoming);
  })) && (!Array.isArray(storedConnections) || storedConnections.every(value => {
    const stored = record(value);
    if (typeof stored.id !== "string") return false;
    if (typeof stored.arrowElementId === "string") return true;
    return equalJson(stored, connectionsById.get(stored.id));
  }));
}

/** Validate authored values before the tolerant decoder substitutes defaults. */
export function validateSnapshotFields(
  storedElements: unknown, storedConnections: unknown,
  elements: readonly JsonObject[], connections: readonly JsonObject[],
): DiagramIssue[] {
  const issues: DiagramIssue[] = [];
  const number = (value: Json) => typeof value === "number" && Number.isFinite(value);
  const nonnegative = (value: Json) => typeof value === "number" && value >= 0;
  function check(
    entries: readonly JsonObject[], stored: unknown, prefix: string,
    fields: Record<string, (value: Json) => boolean>,
  ) {
    const prior = new Map(Array.isArray(stored) ? stored.map(value => [record(value).id, record(value)]) : []);
    for (const entry of entries) {
      if (prefix === "elements" && (typeof entry.type !== "string" || !isSupportedPrimitive(entry.type))) continue;
      for (const [key, valid] of Object.entries(fields)) {
        const value = entry[key];
        if (value === undefined || valid(value) || equalJson(value, prior.get(entry.id)?.[key])) continue;
        issues.push({ code: "invalid-field", path: prefix + "." + key, entityId: String(entry.id),
          message: "Invalid " + key + " on " + String(entry.id) + "." });
      }
    }
  }
  check(elements, storedElements, "elements", {
    x: number, y: number, angle: number, width: nonnegative, height: nonnegative,
    startPoint: point, endPoint: point,
    waypoints: value => Array.isArray(value) && value.every(point),
    children: value => Array.isArray(value) && value.every(item => typeof item === "string"),
    componentId: value => typeof value === "string" && value.length > 0,
    properties: jsonObject,
    semantic: value => jsonObject(value) &&
      (value.responsibility === undefined || typeof value.responsibility === "string") &&
      (value.metadata === undefined || jsonObject(value.metadata)),
  });
  check(connections, storedConnections, "connections", {
    startElementId: value => value === null || typeof value === "string",
    endElementId: value => value === null || typeof value === "string",
    startAngle: value => value === null || number(value),
    endAngle: value => value === null || number(value),
    semantic: value => jsonObject(value) &&
      (value.kind === undefined || typeof value.kind === "string") &&
      (value.direction === undefined || value.direction === "forward" ||
        value.direction === "bidirectional" || value.direction === "undirected") &&
      (value.metadata === undefined || jsonObject(value.metadata)),
  });
  return issues;
}

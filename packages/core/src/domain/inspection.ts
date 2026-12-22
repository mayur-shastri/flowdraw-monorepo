import { componentCatalog, type ComponentCatalog } from "./catalog.js";
import type { Connection, DiagramDocument, DrawElement } from "./model.js";
import { bboxOf, type Box } from "./diagramOps.js";
import { technologyOf } from "./validation.js";

export type EntityRef = { kind: "element" | "connection"; id: string };
export type InspectionScope =
  | { kind: "all" }
  | { kind: "selection" }
  | { kind: "neighbors"; id: string }
  | { kind: "subgraph"; ids: readonly string[]; depth?: number }
  | { kind: "frame"; id: string; recursive?: boolean };

interface InspectionOptions {
  scope?: InspectionScope;
  selection?: readonly EntityRef[];
  limit?: number;
  relationshipLimit?: number;
  catalog?: ComponentCatalog;
}

const compare = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
const clamp = (value: number | undefined, fallback: number, max: number) =>
  value === undefined || !Number.isFinite(value) ? fallback : Math.max(0, Math.min(max, Math.floor(value)));

function nameOf(element: DrawElement, catalog: ComponentCatalog) {
  const technology = technologyOf(element, catalog);
  return element.text?.trim() || (technology && (catalog.get(technology)?.name ?? technology)) ||
    (element.type === "opaque" ? element.sourceType : element.type);
}

function connectionMeaning(connection: Connection) {
  const semantics = connection.semantic;
  if (!semantics) return undefined;
  return { ...semantics,
    kind: typeof semantics.kind === "string" ? semantics.kind : undefined,
    direction: semantics.direction };
}

export function inspectDiagram(document: DiagramDocument, options: InspectionOptions = {}) {
  const { scope = { kind: "all" }, selection = [], catalog = componentCatalog } = options;
  const nodes = new Map(document.elements.filter(el => !el.isDeleted && el.type !== "arrow").map(el => [el.id, el]));
  const connections = document.connections.filter(c => !c.isDeleted);
  const connectionById = new Map(connections.map(c => [c.id, c]));
  const arrowToConnection = new Map(connections.map(c => [c.arrowElementId, c]));
  const incident = new Map<string, Connection[]>();
  const parents = new Map<string, string[]>();
  for (const connection of connections) {
    for (const id of new Set([connection.startElementId, connection.endElementId])) {
      if (!id) continue;
      const current = incident.get(id) ?? [];
      current.push(connection);
      incident.set(id, current);
    }
  }
  for (const element of nodes.values()) {
    if (element.type !== "frame") continue;
    for (const child of new Set(element.children)) {
      if (!nodes.has(child)) continue;
      const direct = parents.get(child) ?? [];
      direct.push(element.id);
      parents.set(child, direct);
    }
  }

  const included = new Set<string>();
  const selectedConnections = new Set<string>();
  const add = (id: string | undefined) => { if (id && nodes.has(id)) included.add(id); };
  function addRelationship(connection: Connection | undefined) {
    if (!connection) return;
    selectedConnections.add(connection.id);
    add(connection.startElementId);
    add(connection.endElementId);
  }
  switch (scope.kind) {
    case "all": for (const id of nodes.keys()) included.add(id); break;
    case "selection":
      for (const ref of selection) {
        if (ref.kind === "element" && nodes.has(ref.id)) add(ref.id);
        else addRelationship(ref.kind === "connection" ? connectionById.get(ref.id) : arrowToConnection.get(ref.id));
      }
      break;
    case "frame": {
      add(scope.id);
      const pending = [scope.id], visited = new Set<string>();
      while (pending.length) {
        const id = pending.pop()!;
        if (visited.has(id)) continue;
        visited.add(id);
        const element = nodes.get(id);
        if (element?.type !== "frame") continue;
        for (const child of element.children) {
          add(child);
          if (scope.recursive !== false) pending.push(child);
        }
      }
      break;
    }
    case "neighbors": case "subgraph": {
      const seeds = scope.kind === "neighbors" ? [scope.id] : scope.ids;
      const depth = scope.kind === "neighbors" ? 1 : clamp(scope.depth, 1, 8);
      for (const seed of seeds) add(seed);
      let frontier = [...included];
      for (let step = 0; step < depth && frontier.length; step++) {
        const next = new Set<string>();
        for (const id of frontier) {
          for (const connection of incident.get(id) ?? []) {
            for (const neighbor of [connection.startElementId, connection.endElementId]) {
              if (neighbor && nodes.has(neighbor) && !included.has(neighbor)) next.add(neighbor);
            }
          }
        }
        for (const id of next) included.add(id);
        frontier = [...next];
      }
      break;
    }
  }

  const nodeIds = [...included].sort(compare).slice(0, clamp(options.limit, 100, 1000));
  const visibleNodes = new Set(nodeIds);
  const visibleConnections = connections.filter(connection => {
    if (scope.kind === "all" && !connection.startElementId && !connection.endElementId) return true;
    const ends = [connection.startElementId, connection.endElementId].filter((id): id is string => !!id);
    return (ends.length > 0 || selectedConnections.has(connection.id)) && ends.every(id => visibleNodes.has(id));
  }).sort((a, b) => compare(a.id, b.id));
  const relationshipLimit = clamp(options.relationshipLimit, 150, 2000);
  const relationships = visibleConnections.slice(0, relationshipLimit).map(connection => ({
    id: connection.id, from: connection.startElementId, to: connection.endElementId,
    semantic: connectionMeaning(connection),
  }));

  return structuredClone({
    title: document.title,
    nodes: nodeIds.map(id => {
      const element = nodes.get(id)!;
      const technology = technologyOf(element, catalog);
      const definition = technology ? catalog.get(technology) : undefined;
      return {
        id, name: nameOf(element, catalog), primitive: element.type === "opaque" ? element.sourceType : element.type,
        technology, category: definition?.category, properties: element.properties,
        semantic: element.semantic, parentIds: parents.get(id)?.sort(compare),
        ...(element.type === "frame" ? {
          memberIds: [...new Set(element.children)].filter(child => visibleNodes.has(child)).sort(compare),
          memberCount: new Set(element.children.filter(child => nodes.has(child))).size,
        } : {}),
      };
    }),
    relationships,
    selected: selection.filter(ref => ref.kind === "element" ? nodes.has(ref.id) || arrowToConnection.has(ref.id) : connectionById.has(ref.id))
      .slice(0, 1000)
      .map(ref => {
        const connection = ref.kind === "element" ? arrowToConnection.get(ref.id) : undefined;
        return connection ? { kind: "connection" as const, id: connection.id } : ref;
      }),
    truncated: nodeIds.length < included.size || visibleConnections.length > relationshipLimit,
  });
}

export function inspectEntity(document: DiagramDocument, ref: EntityRef,
  options: { visual?: boolean; catalog?: ComponentCatalog } = {}) {
  const catalog = options.catalog ?? componentCatalog;
  if (ref.kind === "connection") {
    const connection = document.connections.find(record => !record.isDeleted && record.id === ref.id);
    if (!connection) return undefined;
    const arrow = document.elements.find(el => !el.isDeleted && el.id === connection.arrowElementId);
    return structuredClone({
      kind: "connection" as const, id: connection.id, from: connection.startElementId, to: connection.endElementId,
      semantic: connectionMeaning(connection),
      ...(options.visual && arrow?.type === "arrow" ? { visual: {
        arrowId: arrow.id, style: arrow.style, start: arrow.startPoint, end: arrow.endPoint,
        sides: { start: arrow.startSide, end: arrow.endSide }, routing: arrow.routing,
        startArrow: arrow.startArrow, lineStyle: arrow.lineStyle, waypoints: arrow.waypoints,
      } } : {}),
    });
  }
  const element = document.elements.find(el => !el.isDeleted && el.id === ref.id);
  if (!element) return undefined;
  const technology = technologyOf(element, catalog);
  const bounds: Box | undefined = options.visual ? bboxOf(element) : undefined;
  return structuredClone({
    kind: "element" as const, id: element.id, name: nameOf(element, catalog),
    primitive: element.type === "opaque" ? element.sourceType : element.type,
    technology, properties: element.properties, semantic: element.semantic,
    parentIds: document.elements.flatMap(frame => frame.type === "frame" && !frame.isDeleted &&
      frame.children.includes(element.id) ? [frame.id] : []).sort(compare),
    ...(element.type === "frame" ? { memberIds: [...new Set(element.children)].sort(compare) } : {}),
    ...(options.visual ? { visual: { bounds, angle: element.angle, style: element.style } } : {}),
  });
}

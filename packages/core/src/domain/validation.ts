import { componentCatalog, type ComponentCatalog } from "./catalog.js";
import { jsonObject, type DiagramIssue } from "./codec.js";
import type { DiagramDocument, DrawElement } from "./model.js";

export function technologyOf(element: DrawElement, catalog: ComponentCatalog = componentCatalog) {
  const identity = element.componentId ?? (element.type === "icon" ? element.icon || undefined : undefined);
  return identity ? catalog.get(identity)?.technologyId ?? identity : undefined;
}

export function validateDocument(document: DiagramDocument, catalog: ComponentCatalog = componentCatalog): DiagramIssue[] {
  const issues: DiagramIssue[] = [];
  const add = (code: string, id: string, path: string, message: string) =>
    issues.push({ code, entityId: id, path, message });
  const live = new Map<string, DrawElement>();
  const elementIds = new Set<string>();
  const connectionIds = new Set<string>();
  const parents = new Map<string, Set<string>>();

  for (const element of document.elements) {
    if (!element.id.trim() || elementIds.has(element.id)) {
      add("element-id", element.id, "elements", "Element IDs must be non-empty and unique.");
    }
    elementIds.add(element.id);
    if (element.isDeleted) continue;
    live.set(element.id, element);
    if (element.type === "opaque") continue;
    if (![element.x, element.y, element.width, element.height, element.angle].every(Number.isFinite) ||
      element.width < 0 || element.height < 0) {
      add("geometry", element.id, "bounds", "Geometry must be finite with nonnegative dimensions.");
    }
    const technology = technologyOf(element, catalog);
    const definition = technology ? catalog.get(technology) : undefined;
    for (const [key, field] of Object.entries(definition?.properties ?? {})) {
      const value = element.properties?.[key];
      if (value === undefined ? field.required === true : typeof value !== field.type ||
        (typeof value === "number" && !Number.isFinite(value))) {
        add("component-property", element.id, "properties." + key, "Expected " + field.type + " for " + key + ".");
      }
    }
    if (element.properties !== undefined && !jsonObject(element.properties)) {
      add("component-property", element.id, "properties", "Properties must be JSON.");
    }
  }

  const attached = new Map<string, string>();
  for (const connection of document.connections) {
    const id = connection.id;
    if (!id.trim() || connectionIds.has(id)) {
      add("connection-id", id, "connections", "Connection IDs must be non-empty and unique.");
    }
    connectionIds.add(id);
    if (connection.isDeleted) continue;
    const arrow = live.get(connection.arrowElementId);
    if (arrow?.type !== "arrow" || arrow.connectionId !== id || attached.has(connection.arrowElementId)) {
      add("connection-arrow", id, "arrowElementId", "Expected a unique matching arrow: " + connection.arrowElementId);
    }
    attached.set(connection.arrowElementId, id);
    for (const [path, endpoint] of [["startElementId", connection.startElementId], ["endElementId", connection.endElementId]] as const) {
      if (endpoint === undefined) continue;
      const target = live.get(endpoint);
      if (!target || target.type === "arrow" || target.type === "line") {
        add("invalid-endpoint", id, path, "Endpoint must reference a live connectable element: " + endpoint);
      }
    }
  }
  for (const element of live.values()) {
    if (element.type === "arrow" && !attached.has(element.id)) {
      add("orphan-arrow", element.id, "connectionId", "Arrow has no live connection record.");
    }
    if (element.type !== "frame") continue;
    const members = new Set<string>();
    for (const child of element.children) {
      if (!live.has(child) || members.has(child)) {
        add("invalid-member", element.id, "children", "Invalid or repeated frame member: " + child);
      }
      members.add(child);
      const direct = parents.get(child) ?? new Set<string>();
      direct.add(element.id);
      parents.set(child, direct);
    }
  }
  for (const [child, direct] of parents) {
    if (direct.size > 1) add("multiple-parents", child, "children",
      "Expected one direct parent; found " + [...direct].sort().join(", ") + ".");
    if (live.get(child)?.type !== "frame") continue;
    const pending = [...direct], seen = new Set<string>();
    while (pending.length) {
      const parent = pending.pop()!;
      if (parent === child) {
        add("containment-cycle", child, "children", "Frame membership creates a cycle through " + parent + ".");
        break;
      }
      if (seen.has(parent)) continue;
      seen.add(parent);
      pending.push(...(parents.get(parent) ?? []));
    }
  }
  return issues;
}

export function introducedIssues(before: DiagramDocument, after: DiagramDocument, catalog?: ComponentCatalog): DiagramIssue[] {
  return additionalIssues(validateDocument(before, catalog), validateDocument(after, catalog));
}

export function additionalIssues(before: readonly DiagramIssue[], after: readonly DiagramIssue[]): DiagramIssue[] {
  const key = (issue: DiagramIssue) => JSON.stringify([issue.code, issue.entityId, issue.path, issue.message]);
  const counts = new Map<string, number>();
  for (const issue of before) {
    const id = key(issue);
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return after.filter(issue => {
    const id = key(issue), count = counts.get(id) ?? 0;
    if (count) counts.set(id, count - 1);
    return count === 0;
  });
}

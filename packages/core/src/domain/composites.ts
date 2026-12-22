import { componentCatalog, type ComponentCatalog } from "./catalog.js";
import type { DiagramDocument, RelationshipSemantics } from "./model.js";
import { applyBatch, type ApplyResult } from "./operations.js";

interface ReplacementEdge {
  id: string;
  arrowId: string;
  /** Explicit null removes meaning that no longer applies after insertion. */
  semantic?: RelationshipSemantics | null;
}

export interface InsertBetweenInput {
  relationshipId: string;
  component: { id: string; technology: string; name?: string };
  incoming: ReplacementEdge;
  outgoing: ReplacementEdge;
}

export function insertBetween(document: DiagramDocument, input: InsertBetweenInput,
  catalog: ComponentCatalog = componentCatalog): ApplyResult {
  const original = document.connections.find(rel => rel.id === input.relationshipId && !rel.isDeleted);
  if (!original?.startElementId || !original.endElementId || original.startElementId === original.endElementId) {
    return { ok: false, errors: [{ code: "insertion-edge", entityId: input.relationshipId,
      path: "relationshipId", message: "Choose a relationship between two different attached elements." }] };
  }
  if (original.semantic && (input.incoming.semantic === undefined || input.outgoing.semantic === undefined)) {
    return { ok: false, errors: [{ code: "relationship-meaning", entityId: original.id,
      path: "semantic", message: "Specify which relationship meanings to retain on the replacement edges." }] };
  }
  const { startElementId: from, endElementId: to } = original;
  const memberId = input.component.id;
  const name = input.component.name;
  // Insert into a shared direct container only when the parent is unambiguous.
  const parents = document.elements.filter(el => el.type === "frame" && !el.isDeleted &&
    el.children.some(id => id === from || id === to));
  const parent = parents.length === 1 ? parents[0] : undefined;
  return applyBatch(document, [
    { kind: "component.create", component: { id: memberId, technology: input.component.technology,
      ...(name === undefined ? {} : { name }), placement: { kind: "between", from, to } } },
    { kind: "connection.remove", id: original.id },
    { kind: "connection.create", id: input.incoming.id, arrowId: input.incoming.arrowId,
      start: { elementId: from }, end: { elementId: memberId },
      ...(input.incoming.semantic ? { semantic: input.incoming.semantic } : {}) },
    { kind: "connection.create", id: input.outgoing.id, arrowId: input.outgoing.arrowId,
      start: { elementId: memberId }, end: { elementId: to },
      ...(input.outgoing.semantic ? { semantic: input.outgoing.semantic } : {}) },
    ...(parent?.type === "frame" && parent.children.includes(from) && parent.children.includes(to)
      ? [{ kind: "frame.setMembers" as const, id: parent.id,
        memberIds: [...parent.children.filter(id => id !== original.arrowElementId), memberId] }] : []),
  ], catalog);
}

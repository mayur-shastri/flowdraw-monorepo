import type { Connection, DiagramDocument, DrawElement } from "./model.js";
import type { ReversibleDiagramChange } from "./history.js";

type Change<T> = { id: string; value: T | null; index: number | null };
export interface CommitPatch {
  elements: Change<DrawElement>[];
  connections: Change<Connection>[];
}

export function commitPatch(receipt: ReversibleDiagramChange): CommitPatch {
  const patch = <T>(entries: { id: string; after: T | null; afterIndex: number; orderChanged: boolean }[]) =>
    entries.map(entry => ({ id: entry.id, value: entry.after, index: entry.orderChanged ? entry.afterIndex : null }));
  return { elements: patch(receipt.elements), connections: patch(receipt.connections) };
}

/** Apply a server patch to its exact predecessor. Transport checks continuity first. */
export function applyCommitPatch(document: DiagramDocument, patch: CommitPatch): DiagramDocument {
  const apply = <T extends { id: string }>(records: readonly T[], changes: Change<T>[]) => {
    if (!changes.length) return records;
    const byId = new Map(changes.map(change => [change.id, change]));
    const next = records.flatMap(record => {
      const change = byId.get(record.id);
      return !change ? [record] : change.index === null && change.value ? [change.value] : [];
    });
    const inserts = changes.filter(change => change.value && change.index !== null)
      .sort((a, b) => a.index! - b.index!);
    for (const change of inserts) next.splice(change.index!, 0, change.value!);
    return next;
  };
  return { ...document, elements: apply(document.elements, patch.elements),
    connections: apply(document.connections, patch.connections) };
}

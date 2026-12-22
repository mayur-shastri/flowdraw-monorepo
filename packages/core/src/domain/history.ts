import { equalJson, type DiagramIssue } from "./codec.js";
import type { Connection, DiagramDocument, DrawElement } from "./model.js";
import { introducedIssues } from "./validation.js";
import type { ApplyResult } from "./operations.js";

type Entity = DrawElement | Connection;
interface Entry<T> {
  id: string;
  before: T | null;
  after: T | null;
  beforeIndex: number;
  afterIndex: number;
  orderChanged: boolean;
}

export interface ReversibleDiagramChange {
  elements: Entry<DrawElement>[];
  connections: Entry<Connection>[];
  legacyBefore: DiagramIssue[];
  legacyAfter: DiagramIssue[];
}

export function sameEntity<T extends Entity>(a: T | null, b: T | null) {
  if (a === b) return true;
  if (!a || !b) return false;
  const { version: _a, versionNonce: _an, ...left } = a;
  const { version: _b, versionNonce: _bn, ...right } = b;
  return equalJson(left, right);
}

function capture<T extends Entity>(before: readonly T[], after: readonly T[]): Entry<T>[] {
  if (before === after) return [];
  const positions = (records: readonly T[]) => new Map(records.map((value, index) => [value.id, { value, index }]));
  const a = positions(before), b = positions(after);
  const common = before.filter(value => b.has(value.id)).map(value => value.id);
  const afterCommon = after.filter(value => a.has(value.id)).map(value => value.id);
  const reordered = new Set(common.filter((id, index) => id !== afterCommon[index]));
  const changes: Entry<T>[] = [];
  for (const id of new Set([...a.keys(), ...b.keys()])) {
    const left = a.get(id), right = b.get(id);
    const before = left?.value ?? null, after = right?.value ?? null;
    const orderChanged = reordered.has(id) || !left || !right;
    if (orderChanged || !sameEntity(before, after)) changes.push({
      id, before, after, beforeIndex: left?.index ?? -1, afterIndex: right?.index ?? -1, orderChanged,
    });
  }
  return changes;
}

export function captureDiagramChange(before: DiagramDocument, after: DiagramDocument, baselineIssues?: DiagramIssue[]): ReversibleDiagramChange {
  const elements = capture(before.elements, after.elements), connections = capture(before.connections, after.connections);
  // Legacy diagnostics are needed only when undo restores an already broken reference.
  const legacyBefore = elements.length || connections.length ? baselineIssues ?? introducedIssues(after, before) : [];
  return { elements, connections, legacyBefore, legacyAfter: [] };
}

function restore<T extends Entity>(current: readonly T[], entries: Entry<T>[], direction: "undo" | "redo") {
  if (!entries.length) return { records: current, conflicts: [] };
  const map = new Map(current.map(record => [record.id, record]));
  const expected = direction === "undo" ? "after" : "before";
  const target = direction === "undo" ? "before" : "after";
  const index = direction === "undo" ? "beforeIndex" : "afterIndex";
  const conflicts = entries.filter(entry => {
    const value = map.get(entry.id) ?? null;
    return !(entry[expected] === null && value?.isDeleted) && !sameEntity(value, entry[expected]);
  }).map(entry => entry.id);
  if (conflicts.length) return { records: current, conflicts };

  const changes = new Map(entries.map(entry => [entry.id, entry]));
  const records = current.flatMap(record => {
    const entry = changes.get(record.id);
    if (!entry) return [record];
    const value = entry[target];
    return value && !entry.orderChanged ? [value] : [];
  });
  const toInsert = entries.filter(entry => entry[target] && entry.orderChanged)
    .sort((a, b) => a[index] - b[index]);
  for (const entry of toInsert) {
    const value = entry[target];
    if (value) records.splice(Math.min(records.length, entry[index]), 0, value);
  }
  return { records, conflicts };
}

/** Apply a scoped receipt created by captureDiagramChange. Adapters own peer versions. */
export function applyDiagramChange(base: DiagramDocument, change: ReversibleDiagramChange,
  direction: "undo" | "redo"): ApplyResult {
  const elements = restore(base.elements, change.elements, direction);
  const connections = restore(base.connections, change.connections, direction);
  const conflicts = [...elements.conflicts, ...connections.conflicts];
  if (conflicts.length) return { ok: false, errors: conflicts.map(entityId => ({
    code: "history-mismatch", entityId, path: "history", message: "This item has changed since the recorded edit.",
  })) };
  const document = { ...base, elements: elements.records, connections: connections.records };
  const allowed = direction === "undo" ? change.legacyBefore : change.legacyAfter;
  const errors = allowed.length
    ? introducedIssues(base, document).filter(issue => !allowed.some(legacy => equalJson(legacy, issue)))
    : introducedIssues(base, document);
  if (errors.length) return { ok: false, errors };
  return { ok: true, document, changes: {
    elementIds: change.elements.map(entry => entry.id),
    connectionIds: change.connections.map(entry => entry.id),
  } };
}

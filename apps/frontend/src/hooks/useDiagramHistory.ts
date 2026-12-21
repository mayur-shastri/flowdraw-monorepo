import { useCallback, useRef, useState } from "react";
import type { SetStateAction } from "react";
import type { Connection, DrawElement } from "../types";
import { setItemLocalStorage } from "../utils/localStorage";

type Snapshot = { elements: DrawElement[]; connections: Connection[] };
type History = { undo: Snapshot[]; redo: Snapshot[] };
type Entity = DrawElement | Connection;

function content({ version: _version, versionNonce: _nonce, ...entity }: Entity) {
  return JSON.stringify(entity);
}

function sameEntities(before: Entity[], after: Entity[]) {
  return before.length === after.length &&
    before.every((entity, index) => entity === after[index] || content(entity) === content(after[index]));
}

function revise<T extends Entity>(before: T[], after: T[]): T[] {
  const byId = new Map(before.map(entity => [entity.id, entity]));
  const next = after.map(entity => {
    const previous = byId.get(entity.id);
    byId.delete(entity.id);
    if (previous === entity || (previous && content(previous) === content(entity))) return previous;
    return {
      ...entity,
      version: Math.max(Date.now(), (previous?.version ?? 0) + 1),
      versionNonce: Math.random(),
      isDeleted: entity.isDeleted ?? false,
    };
  });
  for (const entity of byId.values()) {
    if (entity.isDeleted) next.push(entity);
    else next.push({
      ...entity,
      version: Math.max(Date.now(), entity.version + 1),
      versionNonce: Math.random(),
      isDeleted: true,
    });
  }
  return next.length === before.length && next.every((entity, index) => entity === before[index]) ? before : next;
}

function apply<T>(action: SetStateAction<T>, previous: T): T {
  return typeof action === "function" ? (action as (value: T) => T)(previous) : action;
}

export function useDiagramHistory(diagramId: string | null) {
  const [snapshot, render] = useState<Snapshot>({ elements: [], connections: [] });
  const current = useRef(snapshot);
  const [history, renderHistory] = useState<History>({ undo: [], redo: [] });
  const stacks = useRef(history);
  const gestureStart = useRef<Snapshot | null>(null);

  const publish = useCallback((next: Snapshot) => {
    current.current = next;
    render(next);
  }, []);

  const updateHistory = useCallback((next: History) => {
    stacks.current = next;
    renderHistory(next);
  }, []);

  const record = useCallback((before: Snapshot) => {
    updateHistory({ undo: [...stacks.current.undo.slice(-49), before], redo: [] });
  }, [updateHistory]);

  const writeEdit = useCallback((next: Snapshot) => {
    const before = current.current;
    publish(next);
    if (!diagramId) return;
    if (next.elements !== before.elements) setItemLocalStorage(`${diagramId}_elements`, next.elements);
    if (next.connections !== before.connections) setItemLocalStorage(`${diagramId}_connections`, next.connections);
  }, [diagramId, publish]);

  // Loading and peer updates replace data without adding local undo steps.
  const setElements = useCallback((action: SetStateAction<DrawElement[]>) => {
    publish({ ...current.current, elements: apply(action, current.current.elements) });
  }, [publish]);
  const setConnections = useCallback((action: SetStateAction<Connection[]>) => {
    publish({ ...current.current, connections: apply(action, current.current.connections) });
  }, [publish]);

  const setElementsWithUndo = useCallback((update: (previous: DrawElement[]) => DrawElement[]) => {
    if (!diagramId) return;
    const before = current.current;
    const elements = revise(before.elements, update(before.elements));
    if (elements === before.elements) return;
    if (!gestureStart.current) record(before);
    writeEdit({ ...current.current, elements });
  }, [diagramId, record, writeEdit]);

  const setConnectionsWithUndo = useCallback((update: (previous: Connection[]) => Connection[]) => {
    if (!diagramId) return;
    const before = current.current;
    const connections = revise(before.connections, update(before.connections));
    if (connections === before.connections) return;
    if (!gestureStart.current) record(before);
    writeEdit({ ...current.current, connections });
  }, [diagramId, record, writeEdit]);

  const beginGesture = useCallback(() => {
    gestureStart.current ??= current.current;
  }, []);
  const endGesture = useCallback(() => {
    const before = gestureStart.current;
    gestureStart.current = null;
    if (before && (!sameEntities(before.elements, current.current.elements) ||
      !sameEntities(before.connections, current.current.connections))) record(before);
  }, [record]);
  const cancelGesture = useCallback(() => {
    const before = gestureStart.current;
    gestureStart.current = null;
    if (before && before !== current.current) writeEdit({
      elements: revise(current.current.elements, before.elements),
      connections: revise(current.current.connections, before.connections),
    });
  }, [writeEdit]);

  const handleUndo = useCallback(() => {
    const { undo, redo } = stacks.current;
    const previous = undo[undo.length - 1];
    if (!previous || gestureStart.current) return;
    updateHistory({ undo: undo.slice(0, -1), redo: [...redo, current.current] });
    writeEdit(previous);
  }, [updateHistory, writeEdit]);

  const handleRedo = useCallback(() => {
    const { undo, redo } = stacks.current;
    const next = redo[redo.length - 1];
    if (!next || gestureStart.current) return;
    updateHistory({ undo: [...undo, current.current], redo: redo.slice(0, -1) });
    writeEdit(next);
  }, [updateHistory, writeEdit]);

  const resetHistory = useCallback(() => {
    gestureStart.current = null;
    updateHistory({ undo: [], redo: [] });
  }, [updateHistory]);

  return {
    ...snapshot, undoStack: history.undo, redoStack: history.redo, resetHistory,
    setElements, setConnections, setElementsWithUndo, setConnectionsWithUndo,
    beginGesture, endGesture, cancelGesture, handleUndo, handleRedo,
  };
}

import { useCallback, useRef, useState } from "react";
import type { SetStateAction } from "react";
import {
  applyBatch, applyDiagramChange, captureDiagramChange, previewGesture, sameEntity,
  type Connection, type DiagramDocument, type DiagramOperation, type DrawElement,
  type GesturePreviewOperation, type ReversibleDiagramChange,
} from "@flowdraw/core/diagram";
import { setItemLocalStorage } from "../utils/localStorage";

type Snapshot = { elements: DrawElement[]; connections: Connection[] };
type History = { undo: ReversibleDiagramChange[]; redo: ReversibleDiagramChange[] };
type Entity = DrawElement | Connection;
const asDocument = (snapshot: Snapshot): DiagramDocument => ({ schemaVersion: 1, title: "", ...snapshot });

/** Stamp accepted local writes for the existing WebRTC merge adapter. */
function revise<T extends Entity>(before: T[], after: readonly T[]): T[] {
  if (after === before) return before;
  const prior = new Map(before.map(entity => [entity.id, entity]));
  const next = after.map(entity => {
    const previous = prior.get(entity.id);
    prior.delete(entity.id);
    if (previous && sameEntity(previous, entity)) return previous;
    return { ...entity, version: Math.max(Date.now(), (previous?.version ?? 0) + 1),
      versionNonce: Math.random() };
  });
  for (const missing of prior.values()) {
    next.push(missing.isDeleted ? missing : { ...missing, isDeleted: true,
      version: Math.max(Date.now(), missing.version + 1), versionNonce: Math.random() });
  }
  return next.length === before.length && next.every((entity, index) => entity === before[index]) ? before : next;
}

function apply<T>(action: SetStateAction<T>, previous: T): T {
  return typeof action === "function" ? (action as (value: T) => T)(previous) : action;
}

export function useDiagramHistory(diagramId: string | null) {
  const [snapshot, render] = useState<Snapshot>({ elements: [], connections: [] });
  const [preview, renderPreview] = useState<DiagramDocument>();
  const current = useRef(snapshot);
  const [history, renderHistory] = useState<History>({ undo: [], redo: [] });
  const stacks = useRef(history);
  const gestureActive = useRef(false);

  const publish = useCallback((next: Snapshot) => {
    current.current = next;
    render(next);
  }, []);

  const updateHistory = useCallback((next: History) => {
    stacks.current = next;
    renderHistory(next);
  }, []);

  const accept = useCallback((result: DiagramDocument) => {
    const before = current.current;
    const next = {
      elements: revise(before.elements, result.elements),
      connections: revise(before.connections, result.connections),
    };
    if (next.elements === before.elements && next.connections === before.connections) return;
    publish(next);
    if (!diagramId) return;
    if (next.elements !== before.elements) setItemLocalStorage(`${diagramId}_elements`, next.elements);
    if (next.connections !== before.connections) setItemLocalStorage(`${diagramId}_connections`, next.connections);
  }, [diagramId, publish]);

  // Reserved for initial hydration, recovery and received WebRTC snapshots.
  const receiveElements = useCallback((action: SetStateAction<DrawElement[]>) => {
    publish({ ...current.current, elements: apply(action, current.current.elements) });
  }, [publish]);
  const receiveConnections = useCallback((action: SetStateAction<Connection[]>) => {
    publish({ ...current.current, connections: apply(action, current.current.connections) });
  }, [publish]);

  const dispatch = useCallback((operations: readonly DiagramOperation[]) => {
    if (!diagramId) return;
    const base = asDocument(current.current);
    const result = applyBatch(base, operations);
    if (!result.ok) return result;
    const receipt = captureDiagramChange(base, result.document, result.legacyIssues);
    if (receipt.elements.length || receipt.connections.length) {
      accept(result.document);
      updateHistory({ undo: [...stacks.current.undo.slice(-49), receipt], redo: [] });
    }
    return result;
  }, [accept, diagramId, updateHistory]);

  const beginGesture = useCallback(() => { gestureActive.current = true; }, []);
  const endGesture = useCallback(() => {
    gestureActive.current = false;
    renderPreview(undefined);
  }, []);
  const showGesture = useCallback((operation: GesturePreviewOperation) => {
    if (gestureActive.current) renderPreview(previewGesture(asDocument(current.current), operation));
  }, []);
  const showErasure = useCallback((ids: ReadonlySet<string>) => {
    if (!gestureActive.current) return;
    const doc = asDocument(current.current);
    renderPreview({ ...doc, elements: doc.elements.map(el => ids.has(el.id) ? { ...el, isMarkedForDeletion: true } : el) });
  }, []);

  const stepHistory = useCallback((direction: "undo" | "redo") => {
    if (gestureActive.current) return;
    const { undo, redo } = stacks.current;
    const source = direction === "undo" ? undo : redo;
    const entry = source[source.length - 1];
    if (!entry) return;
    const result = applyDiagramChange(asDocument(current.current), entry, direction);
    if (!result.ok) return result;
    accept(result.document);
    updateHistory(direction === "undo"
      ? { undo: undo.slice(0, -1), redo: [...redo, entry] }
      : { undo: [...undo, entry], redo: redo.slice(0, -1) });
    return result;
  }, [accept, updateHistory]);

  const resetHistory = useCallback(() => {
    endGesture();
    updateHistory({ undo: [], redo: [] });
  }, [endGesture, updateHistory]);

  return { ...snapshot, preview, dispatch, stepHistory, resetHistory,
    undoStack: history.undo, redoStack: history.redo, beginGesture, endGesture,
    showGesture, showErasure, receiveElements, receiveConnections };
}

import { useCallback, useEffect, useRef, useState } from "react";
import { previewGesture, type DiagramDocument, type DiagramOperation, type GesturePreviewOperation } from "@flowdraw/core/diagram";
import { CollaborationSession, type CollaborationView } from "../collaboration/session";

export type EditorBasis = ReturnType<CollaborationSession["gestureBasis"]>;
const empty: DiagramDocument = { schemaVersion: 1, title: "", elements: [], connections: [] };
const initial: CollaborationView = { connection: "joining", peers: [], pending: 0, held: 0, dirty: false, undo: 0, redo: 0 };

export function useDiagramHistory(diagramId: string | null, attempt: number) {
  const [view, render] = useState(initial);
  const [preview, renderPreview] = useState<DiagramDocument>();
  const session = useRef<CollaborationSession | undefined>(undefined);
  const gesture = useRef<{ document: DiagramDocument; basis: EditorBasis } | undefined>(undefined);
  const doc = useRef(empty);
  useEffect(() => {
    render(initial);
    renderPreview(undefined);
    gesture.current = undefined;
    doc.current = empty;
    if (!diagramId) return;
    const next = new CollaborationSession(diagramId, value => {
      doc.current = value.document ?? empty;
      render(value);
    });
    session.current = next;
    void next.start().catch(() => render({ ...initial, connection: "offline", issue: "Could not start collaboration." }));
    return () => {
      session.current = undefined;
      next.dispose();
    };
  }, [diagramId, attempt]);

  const beginGesture = useCallback(() => {
    gesture.current = { document: doc.current, basis: session.current?.gestureBasis() };
  }, []);
  const endGesture = useCallback(() => {
    gesture.current = undefined;
    renderPreview(undefined);
  }, []);
  const showGesture = useCallback((operation: GesturePreviewOperation) => {
    if (gesture.current) renderPreview(previewGesture(gesture.current.document, operation));
  }, []);
  const showErasure = useCallback((ids: ReadonlySet<string>) => {
    if (gesture.current) {
      const source = gesture.current.document;
      renderPreview({ ...source, elements: source.elements.map(el =>
        ids.has(el.id) ? { ...el, isMarkedForDeletion: true } : el) });
    }
  }, []);
  const captureBasis = useCallback(() => gesture.current?.basis ?? session.current?.gestureBasis(), []);
  const dispatch = useCallback((operations: readonly DiagramOperation[], basis = captureBasis()) =>
    session.current?.dispatch(operations, basis), [captureBasis]);
  const stepHistory = useCallback((direction: "undo" | "redo") => {
    if (!gesture.current) session.current?.history(direction);
  }, []);
  const save = useCallback(() => session.current?.save() ?? Promise.resolve(false), []);
  const onCursor = useCallback((x: number, y: number) => session.current?.cursor(x, y), []);
  const exportRecovery = useCallback(() => session.current?.exportRecovery(), []);
  const clearRecovery = useCallback(() => session.current?.clearRecovery(), []);
  return { view, preview, beginGesture, endGesture, showGesture, showErasure, dispatch, stepHistory, captureBasis,
    save, onCursor, exportRecovery, clearRecovery };
}

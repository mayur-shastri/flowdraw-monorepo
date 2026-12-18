import { useState } from "react";
import { useCanvasContext } from "../contexts/CanvasContext/CanvasContext";
import { DrawElement, TranslatingStartState } from "../types";
import { resolveAnchor } from "../utils/anchors";
import { frameDescendants } from "../utils/diagramOps";

export function useTranslateElements() {
  const {
    setElements,
    elements,
    selectedElementIds,
    selectionBox,
    setSelectionBox,
    connections,
  } = useCanvasContext();

  const [translationStartPositions, setTranslationStartPositions] =
    useState<Record<string, TranslatingStartState>>({});

  const translateElements = (deltaX: number, deltaY: number) => {
    const sdx = deltaX;
    const sdy = deltaY;

    setElements(prevElements => {
      // Members of moved frames follow unless explicitly moved themselves.
      const extra = new Map<string, { x: number; y: number }>();
      for (const id of selectedElementIds) {
        const el = prevElements.find(e => e.id === id);
        if (el && el.type === "frame" && !el.isDeleted) {
          for (const child of frameDescendants(prevElements, id)) {
            if (!selectedElementIds.includes(child)) extra.set(child, { x: sdx, y: sdy });
          }
        }
      }
      const movedIds = new Set([...selectedElementIds, ...extra.keys()]);

      return prevElements.map(element => {
        if(element.isDeleted) return element;
        const isSelected = selectedElementIds.includes(element.id);
        const descDelta = extra.get(element.id);
        const shiftBy = (p: { x: number; y: number }) => ({ x: p.x + sdx, y: p.y + sdy });

        const shiftWhole = () => {
          if (element.type === "arrow") {
            return {
              ...element,
              x: element.x + sdx,
              y: element.y + sdy,
              startPoint: shiftBy(element.startPoint),
              endPoint: shiftBy(element.endPoint),
              waypoints: element.waypoints?.map(shiftBy),
            };
          }
          if (element.type === "freedraw" && element.points) {
            return {
              ...element,
              x: element.x + sdx,
              y: element.y + sdy,
              points: element.points.map(shiftBy),
            };
          }
          return { ...element, x: element.x + sdx, y: element.y + sdy };
        };

        // Case 1: Selected element (move normally)
        if (isSelected) {
          const original = translationStartPositions[element.id] || {
            x: element.x,
            y: element.y,
            ...(element.type === "arrow" && {
              startPoint: element.startPoint,
              endPoint: element.endPoint,
            }),
          };

          // Frames and icons move as rigid boxes; members follow via `extra`.
          if (element.type === "frame" || element.type === "icon") {
            return {
              ...element,
              x: original.x + sdx,
              y: original.y + sdy,
            };
          }

          if (element.type === "arrow") {
            const osp = original.startPoint ?? element.startPoint;
            const oep = original.endPoint ?? element.endPoint;
            return {
              ...element,
              x: original.x + sdx,
              y: original.y + sdy,
              startPoint: { x: osp.x + sdx, y: osp.y + sdy },
              endPoint: { x: oep.x + sdx, y: oep.y + sdy },
            };
          }

          return {
            ...element,
            x: original.x + sdx,
            y: original.y + sdy,
          };
        }

        // Case 1b: member of a moved frame (not explicitly selected)
        if (descDelta) return shiftWhole();

        // Case 2: Connected arrow — update endpoint positions if start or end element is moving
        if (element.type === "arrow") {
          const connection = connections.find(c => c.arrowElementId === element.id);
          if (!connection) return element;

          const startEl = prevElements.find(el => el.id === connection.startElementId);
          const endEl = prevElements.find(el => el.id === connection.endElementId);

          // Single anchor resolver: real per-type geometry instead of the
          // old ellipse-only approximation.
          const getConnectedPoint = (el: DrawElement, angle: number) => resolveAnchor(el, { angle });

          const newStart = (startEl && movedIds.has(startEl.id) && connection.startAngle !== undefined)
            ? getConnectedPoint(startEl, connection.startAngle)
            : element.startPoint;

          const newEnd = (endEl && movedIds.has(endEl.id) && connection.endAngle !== undefined)
            ? getConnectedPoint(endEl, connection.endAngle)
            : element.endPoint;

          return {
            ...element,
            startPoint: newStart,
            endPoint: newEnd,
          };
        }

        // Case 3: Not selected, not connected → return as-is
        return element;
      });
    });

    // Update selection box if needed
    if (selectionBox) {
      setSelectionBox(prev => prev ? {
        ...prev,
        startX: prev.startX + sdx,
        startY: prev.startY + sdy,
      } : null);
    }
  };

  return { translateElements, translationStartPositions, setTranslationStartPositions };
}

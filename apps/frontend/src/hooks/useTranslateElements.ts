import { useState } from "react";
import { useCanvasContext } from "../contexts/CanvasContext/CanvasContext";
import type { DrawElement } from "../types";
import { moveWithFrames } from "../utils/diagramOps";

export function useTranslateElements() {
  const { setElements, selectedElementIds } = useCanvasContext();
  const [translationStartElements, setTranslationStartElements] = useState<DrawElement[]>([]);

  const translateElements = (deltaX: number, deltaY: number) => {
    const delta = { x: deltaX, y: deltaY };
    const translated = moveWithFrames(translationStartElements, new Map(selectedElementIds.map(id => [id, delta])));
    const moved = new Map(translated
      .filter((element, index) => element !== translationStartElements[index])
      .map(element => [element.id, element]));

    setElements(previous => previous.map(element => {
      const position = moved.get(element.id);
      if (!position || element.isDeleted) return element;
      const { x, y } = position;
      if (element.type === "arrow" && position.type === "arrow") {
        return { ...element, x, y, startPoint: position.startPoint, endPoint: position.endPoint, waypoints: position.waypoints };
      }
      if (element.type === "line" && position.type === "line") {
        return { ...element, x, y, startPoint: position.startPoint, endPoint: position.endPoint };
      }
      if (element.type === "freedraw" && position.type === "freedraw") {
        return { ...element, x, y, points: position.points };
      }
      return { ...element, x, y };
    }));
  };

  return { translateElements, setTranslationStartElements };
}

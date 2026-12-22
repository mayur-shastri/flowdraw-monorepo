import { useCallback } from "react";
import { deleteSelectionOperations } from "@flowdraw/core/diagram";
import type { CanvasProps, Connection, DrawElement, ElementStyle } from "../types";
import { generateId } from "../utils/helpers";

interface Props {
  elements: DrawElement[];
  connections: Connection[];
  applyOperations: CanvasProps["applyOperations"];
  selectedElementIds: string[];
  setSelectedElementIds: CanvasProps["setSelectedElementIds"];
}

export function useElementOperations({ elements, connections, applyOperations, selectedElementIds, setSelectedElementIds }: Props) {
  const selectedElements = elements.filter(el => !el.isDeleted && selectedElementIds.includes(el.id));

  const deleteSelectedElements = useCallback(() => {
    const operations = deleteSelectionOperations({ elements, connections }, selectedElementIds);
    if (operations.length && applyOperations(operations)) setSelectedElementIds([]);
  }, [applyOperations, connections, elements, selectedElementIds, setSelectedElementIds]);

  const updateStyle = useCallback((style: Partial<ElementStyle>) => {
    if (selectedElementIds.length) applyOperations([{ kind: "element.style", ids: selectedElementIds, style }]);
  }, [applyOperations, selectedElementIds]);

  const duplicateSelectedElements = useCallback(() => {
    if (!selectedElementIds.length) return;
    const prior = new Set(elements.map(el => el.id));
    applyOperations([{ kind: "elements.duplicate", ids: selectedElementIds, idPrefix: generateId() }], result => {
      setSelectedElementIds(result.changes.elementIds.filter(id => !prior.has(id)));
    });
  }, [applyOperations, elements, selectedElementIds, setSelectedElementIds]);

  return { selectedElements, deleteSelectedElements, duplicateSelectedElements, updateStyle };
}

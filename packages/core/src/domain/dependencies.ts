import type { DiagramDocument } from "./model.js";
import type { DiagramOperation } from "./operations.js";

export const elementKey = (id: string) => "element:" + id;
export const connectionKey = (id: string) => "connection:" + id;
export const hierarchyKey = (id: string) => "hierarchy:" + id;

/** Only opt in operations with bounded dependencies. All others require the exact base. */
export function staleDependencies(document: DiagramDocument, operations: readonly DiagramOperation[]): Set<string> | null {
  const keys = new Set<string>();
  const elements = new Map(document.elements.map(element => [element.id, element]));
  const addElements = (ids: readonly string[]) => ids.forEach(id => keys.add(elementKey(id)));
  for (const operation of operations) {
    switch (operation.kind) {
      case "primitive.create":
        addElements([operation.id]);
        break;
      case "element.style":
      case "elements.rotate":
      case "elements.align":
      case "elements.distribute":
        addElements(operation.ids);
        break;
      case "elements.translate": {
        const visited = new Set<string>();
        const visit = (id: string) => {
          if (visited.has(id)) return;
          visited.add(id);
          keys.add(elementKey(id));
          keys.add(hierarchyKey(id));
          const element = elements.get(id);
          if (element?.type === "frame") element.children.forEach(visit);
        };
        operation.ids.forEach(visit);
        break;
      }
      case "element.matchDimensions":
        addElements([operation.id, operation.referenceId]);
        break;
      case "element.rename":
      case "element.setSemantics":
      case "element.rotateBy":
      case "element.scaleBy":
      case "element.resize":
      case "element.resizeHandle":
      case "element.bounds":
      case "line.endpoint":
      case "component.replaceTechnology":
      case "component.setProperties":
        addElements([operation.id]);
        break;
      default:
        return null;
    }
  }
  return keys;
}

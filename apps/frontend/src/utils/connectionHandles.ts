import { DrawElement, Point } from "../types";
import { resolveAnchor, type AnchorSide } from "./anchors";

export type ConnectableType = "rectangle" | "ellipse" | "diamond" | "rhombus" | "icon" | "frame";

const CONNECTABLE: ReadonlySet<DrawElement["type"]> = new Set([
  "rectangle",
  "ellipse",
  "diamond",
  "rhombus",
  "icon",
  "frame",
]);

export function isConnectable(element: DrawElement): boolean {
  return CONNECTABLE.has(element.type) && !element.isDeleted;
}

export interface ConnectionHandle {
  side: AnchorSide;
  position: Point;
}

/** Edge-midpoint handles, computed from real shape geometry. */
export function getConnectionHandlePositions(element: DrawElement): ConnectionHandle[] {
  if (!isConnectable(element)) return [];
  const sides: AnchorSide[] = ["top", "bottom", "left", "right"];
  return sides.map((side) => ({ side, position: resolveAnchor(element, { side }) }));
}

export interface ConnectionHandleHit extends ConnectionHandle {
  elementId: string;
}

/**
 * Topmost-first hit test against connection handles. Radius is in world
 * units; callers divide a screen-space radius by the canvas scale.
 */
export function findConnectionHandleAt(
  elements: DrawElement[],
  point: Point,
  radius: number
): ConnectionHandleHit | null {
  for (let i = elements.length - 1; i >= 0; i--) {
    const element = elements[i];
    if (!isConnectable(element)) continue;
    for (const handle of getConnectionHandlePositions(element)) {
      const dx = point.x - handle.position.x;
      const dy = point.y - handle.position.y;
      if (dx * dx + dy * dy <= radius * radius) {
        return { elementId: element.id, ...handle };
      }
    }
  }
  return null;
}

/** Attached connectors always commit; free ones need a real drag distance. */
export function shouldCommitArrow(
  startPoint: Point,
  endPoint: Point,
  attached: boolean,
  minWorldDist = 4
): boolean {
  if (attached) return true;
  const dx = endPoint.x - startPoint.x;
  const dy = endPoint.y - startPoint.y;
  return dx * dx + dy * dy >= minWorldDist * minWorldDist;
}

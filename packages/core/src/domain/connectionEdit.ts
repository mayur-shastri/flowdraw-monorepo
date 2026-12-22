import type { ArrowElement, Connection, DrawElement, Point } from "./model.js";
import { inferSide } from "./anchors.js";

export type ArrowEnd = "start" | "end";

/** Where a dragged endpoint is dropped: on a shape, or on empty canvas. */
export interface EndpointSnap {
  point: Point;
  elementId?: string;
}

/** connectionIds bookkeeping for the previously / newly attached shapes. */
export interface ShapePatch {
  id: string;
  connectionId: string;
  /** true = add the connection id, false = remove it. */
  add: boolean;
}

export interface ReassignResult {
  arrow: ArrowElement;
  connection: Connection;
  shapePatches: ShapePatch[];
}

const angleFromCenter = (shape: DrawElement, point: Point): number =>
  Math.atan2(
    point.y - (shape.y + shape.height / 2),
    point.x - (shape.x + shape.width / 2)
  );

/** Reassign ONE endpoint to a snap target. The other end is never touched.
 *  Attaching records side + angle (translate-follow compat) and connectionIds
 *  patches; detaching clears them and removes the stale shape patch. */
export function reassignEndpoint(
  arrow: ArrowElement,
  conn: Connection,
  which: ArrowEnd,
  snap: EndpointSnap,
  elements: DrawElement[]
): ReassignResult {
  const prevId = which === "start" ? conn.startElementId : conn.endElementId;
  const pointKey = which === "start" ? "startPoint" : "endPoint";
  const sideKey = which === "start" ? "startSide" : "endSide";
  const idKey = which === "start" ? "startElementId" : "endElementId";
  const angleKey = which === "start" ? "startAngle" : "endAngle";

  const newArrow: ArrowElement = { ...arrow, [pointKey]: snap.point };
  const newConn: Connection = { ...conn };
  const shapePatches: ShapePatch[] = [];

  if (prevId && prevId !== snap.elementId) {
    shapePatches.push({ id: prevId, connectionId: conn.id, add: false });
  }

  const shape = snap.elementId
    ? elements.find((el) => el.id === snap.elementId)
    : undefined;

  if (shape) {
    newArrow[sideKey] = inferSide(shape, snap.point);
    newConn[idKey] = shape.id;
    newConn[angleKey] = angleFromCenter(shape, snap.point);
    if (prevId !== shape.id) {
      shapePatches.push({ id: shape.id, connectionId: conn.id, add: true });
    }
  } else {
    newArrow[sideKey] = null;
    newConn[idKey] = undefined;
    newConn[angleKey] = undefined;
  }

  return { arrow: newArrow, connection: newConn, shapePatches };
}

/** Apply connectionIds patches to an element list (pure). */
export function applyShapePatches(
  elements: DrawElement[],
  patches: ShapePatch[]
): DrawElement[] {
  if (patches.length === 0) return elements;
  return elements.map((el) => {
    const patch = patches.find((p) => p.id === el.id);
    if (!patch) return el;
    const ids = el.connectionIds ?? [];
    return {
      ...el,
      connectionIds: patch.add
        ? ids.includes(patch.connectionId)
          ? ids
          : [...ids, patch.connectionId]
        : ids.filter((id) => id !== patch.connectionId),
    };
  });
}

const distToSegment = (p: Point, a: Point, b: Point): number => {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = Math.min(
    1,
    Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq)
  );
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
};

/** Which endpoint handle (if any) sits under `point`. Call with the resolved
 *  (on-shape or free) endpoint positions. */
export function findArrowEndpointHandleAt(
  start: Point,
  end: Point,
  point: Point,
  radius: number
): ArrowEnd | null {
  if (Math.hypot(point.x - start.x, point.y - start.y) <= radius) return "start";
  if (Math.hypot(point.x - end.x, point.y - end.y) <= radius) return "end";
  return null;
}

/** Index of the waypoint handle under `point`, or -1. */
export function findWaypointHandleAt(
  waypoints: Point[] | undefined,
  point: Point,
  radius: number
): number {
  if (!waypoints) return -1;
  return waypoints.findIndex(
    (w) => Math.hypot(point.x - w.x, point.y - w.y) <= radius
  );
}

/** Insertion slot for a new waypoint: the leg (start→w1→…→wn→end, as straight
 *  chords) nearest to the click. Order-preserving and routing-independent, so
 *  the click lands in the leg the user pointed at. */
export function waypointInsertSlot(
  start: Point,
  waypoints: Point[],
  end: Point,
  click: Point
): number {
  const nodes = [start, ...waypoints, end];
  let bestSlot = 0;
  let bestDist = Infinity;
  for (let i = 0; i < nodes.length - 1; i++) {
    const d = distToSegment(click, nodes[i], nodes[i + 1]);
    if (d < bestDist) {
      bestDist = d;
      bestSlot = i;
    }
  }
  return bestSlot;
}

/** Index of the path segment nearest to `point` within `maxDist` (-1 when
 *  the path is degenerate or everything is farther away). */
export function nearestPathSegment(path: Point[], point: Point, maxDist: number): number {
  if (path.length < 2) return -1;
  let best = -1;
  let bestDist = maxDist;
  for (let i = 0; i < path.length - 1; i++) {
    const d = distToSegment(point, path[i], path[i + 1]);
    if (d <= bestDist) {
      bestDist = d;
      best = i;
    }
  }
  return best;
}

/** Index of the path segment nearest to `point` (-1 when path < 2 points). */
export function nearestSegmentIndex(path: Point[], point: Point): number {
  if (path.length < 2) return -1;
  let best = 0;
  let bestDist = Infinity;
  for (let i = 0; i < path.length - 1; i++) {
    const d = distToSegment(point, path[i], path[i + 1]);
    if (d < bestDist) {
      bestDist = d;
      best = i;
    }
  }
  return best;
}

/** Insert a waypoint into a path by splitting its nearest segment (pure).
 *  Returns the new path plus the insertion index. */
export function spliceWaypoint(
  path: Point[],
  waypoint: Point
): { path: Point[]; index: number } {
  const seg = nearestSegmentIndex(path, waypoint);
  if (seg === -1) return { path: [...path, waypoint], index: path.length };
  const next = [...path];
  next.splice(seg + 1, 0, waypoint);
  return { path: next, index: seg + 1 };
}

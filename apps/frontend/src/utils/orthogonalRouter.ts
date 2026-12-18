import { Point } from "../types";
import type { AnchorSide } from "./anchors";
import { spliceWaypoint } from "./connectionEdit";

export interface RouteObstacle {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface RouteRequest {
  start: Point;
  end: Point;
  startSide: AnchorSide | null;
  endSide: AnchorSide | null;
  obstacles: RouteObstacle[];
  /** Minimum gap between a route and any node. Defaults to 20. */
  clearance?: number;
}

interface ExpandedRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

function expand(rect: RouteObstacle, clearance: number): ExpandedRect {
  return {
    left: rect.x - clearance,
    top: rect.y - clearance,
    right: rect.x + rect.width + clearance,
    bottom: rect.y + rect.height + clearance,
  };
}

function pointInExpanded(p: Point, r: ExpandedRect): boolean {
  return p.x > r.left && p.x < r.right && p.y > r.top && p.y < r.bottom;
}

/** True when an axis-aligned segment passes through a rect's interior. */
export function segmentHitsRect(a: Point, b: Point, rect: RouteObstacle): boolean {
  if (a.y === b.y) {
    if (a.y <= rect.y || a.y >= rect.y + rect.height) return false;
    return Math.max(a.x, b.x) > rect.x && Math.min(a.x, b.x) < rect.x + rect.width;
  }
  if (a.x === b.x) {
    if (a.x <= rect.x || a.x >= rect.x + rect.width) return false;
    return Math.max(a.y, b.y) > rect.y && Math.min(a.y, b.y) < rect.y + rect.height;
  }
  return false;
}

const EPS = 1e-9;

function same(p: Point, q: Point): boolean {
  return Math.abs(p.x - q.x) < EPS && Math.abs(p.y - q.y) < EPS;
}

/** Drop duplicate joints and straight-through (or doubled-back) waypoints. */
export function collapseCollinear(points: Point[]): Point[] {
  const deduped = points.filter((p, i) => i === 0 || !same(p, points[i - 1]));
  const out: Point[] = [];
  for (const p of deduped) {
    out.push(p);
    for (;;) {
      const n = out.length;
      if (n < 3) break;
      const a = out[n - 3];
      const b = out[n - 2];
      const c = out[n - 1];
      const abx = b.x - a.x;
      const aby = b.y - a.y;
      const bcx = c.x - b.x;
      const bcy = c.y - b.y;
      const axisAligned =
        (Math.abs(abx) < EPS || Math.abs(aby) < EPS) &&
        (Math.abs(bcx) < EPS || Math.abs(bcy) < EPS);
      if (!axisAligned) break;
      const dot = abx * bcx + aby * bcy;
      if (dot >= 0 && (Math.abs(abx) < EPS) === (Math.abs(bcx) < EPS)) {
        // Same axis, same direction: b is redundant.
        out.splice(n - 2, 1);
        continue;
      }
      if (dot < 0 && (Math.abs(abx) < EPS) === (Math.abs(bcx) < EPS)) {
        // Doubled back over the incoming segment: if c lands back on it,
        // shortcut through c. Only an exact return to a removes both points;
        // the true path end is never dropped.
        const t =
          Math.abs(abx) > EPS
            ? (c.x - a.x) / abx
            : (c.y - a.y) / aby;
        if (t >= -EPS && t <= 1 + EPS) {
          out.splice(n - 2, t <= EPS ? 2 : 1);
          continue;
        }
      }
      break;
    }
  }
  // Safety net: never emit zero-length segments (they read as false
  // collisions in segment tests).
  return out.filter((p, i) => i === 0 || !same(p, out[i - 1]));
}

type ExitDir = [number, number];

const EXIT_DIR: Record<AnchorSide, ExitDir> = {
  top: [0, -1],
  bottom: [0, 1],
  left: [-1, 0],
  right: [1, 0],
};

function baseWaypoints(
  start: Point,
  end: Point,
  startSide: AnchorSide,
  endSide: AnchorSide,
  c: number
): Point[] {
  const pts: Point[] = [];
  const exit: ExitDir = EXIT_DIR[startSide];
  pts.push({ x: start.x + exit[0] * c, y: start.y + exit[1] * c });

  const stub = pts[pts.length - 1];
  const midX = (start.x + end.x) / 2;
  const midY = (start.y + end.y) / 2;

  if (startSide === "top" || startSide === "bottom") {
    if (endSide === "top" || endSide === "bottom") {
      // Skip the midpoint jog when the columns nearly align: it would be
      // a sub-clearance wiggle, not a real bend. Elbow directly at the
      // approach column instead.
      if (Math.abs(start.x - end.x) >= c) {
        pts.push({ x: midX, y: stub.y });
        pts.push({ x: midX, y: end.y + (endSide === "top" ? -c : c) });
      } else {
        pts.push({ x: end.x, y: stub.y });
      }
    } else {
      pts.push({ x: end.x + (endSide === "left" ? -c : c), y: stub.y });
      pts.push({ x: end.x + (endSide === "left" ? -c : c), y: end.y });
    }
  } else {
    if (endSide === "left" || endSide === "right") {
      // Same narrow-gap rule as above.
      if (Math.abs(start.y - end.y) >= c) {
        pts.push({ x: stub.x, y: midY });
        pts.push({ x: end.x + (endSide === "left" ? -c : c), y: midY });
      } else {
        pts.push({ x: end.x + (endSide === "left" ? -c : c), y: stub.y });
      }
    } else {
      pts.push({ x: stub.x, y: end.y + (endSide === "top" ? -c : c) });
    }
  }

  if (endSide === "top") pts.push({ x: end.x, y: end.y - c });
  else if (endSide === "bottom") pts.push({ x: end.x, y: end.y + c });
  else if (endSide === "left") pts.push({ x: end.x - c, y: end.y });
  else pts.push({ x: end.x + c, y: end.y });

  return pts;
}

export type DetourEdge = "top" | "bottom" | "left" | "right";

/**
 * Insert a two-point detour around an expanded rect for one segment.
 * A preferred edge wins over the larger-gap rule: that is the hysteresis
 * input — the incumbent side persists until it stops working.
 */
function detour(a: Point, b: Point, r: ExpandedRect, bias?: DetourEdge | null): [Point, Point] {
  if (a.y === b.y) {
    if (bias === "top") return [{ x: a.x, y: r.top }, { x: b.x, y: r.top }];
    if (bias === "bottom") return [{ x: a.x, y: r.bottom }, { x: b.x, y: r.bottom }];
    const gapTop = Math.abs(a.y - r.top);
    const gapBottom = Math.abs(r.bottom - a.y);
    const y = gapTop > gapBottom ? r.top : gapTop < gapBottom ? r.bottom : r.top;
    return [
      { x: a.x, y },
      { x: b.x, y },
    ];
  }
  if (bias === "left") return [{ x: r.left, y: a.y }, { x: r.left, y: b.y }];
  if (bias === "right") return [{ x: r.right, y: a.y }, { x: r.right, y: b.y }];
  const gapLeft = Math.abs(a.x - r.left);
  const gapRight = Math.abs(r.right - a.x);
  const x = gapLeft > gapRight ? r.left : gapLeft < gapRight ? r.right : r.left;
  return [
    { x, y: a.y },
    { x, y: b.y },
  ];
}

/**
 * Orthogonal elbow router. Deterministic in its inputs: the same request
 * always yields the same waypoints, and ties break toward top/left, so
 * small pointer moves cannot flap the topology.
 */
export function routeOrthogonal(req: RouteRequest, bias?: DetourEdge | null): Point[] {
  const { start, end, startSide, endSide, obstacles } = req;
  const c = req.clearance ?? 20;
  if (!startSide || !endSide) return [];

  const relevant = obstacles.filter(
    (o) => o.width > 0 && o.height > 0 && !pointInExpanded(start, expand(o, 0)) && !pointInExpanded(end, expand(o, 0))
  );
  const expanded = relevant.map((o) => expand(o, c));

  let path = collapseCollinear([
    start,
    ...baseWaypoints(start, end, startSide, endSide, c),
    end,
  ]);

  for (let pass = 0; pass < 4; pass++) {
    let changed = false;
    const next: Point[] = [path[0]];
    for (let i = 0; i + 1 < path.length; i++) {
      const a = path[i];
      const b = path[i + 1];
      let placed = false;
      for (const r of expanded) {
        // Never detour from inside a box: overlapping nodes are accepted.
        if (pointInExpanded(a, r) || pointInExpanded(b, r)) continue;
        if (
          segmentHitsRect(a, b, {
            x: r.left,
            y: r.top,
            width: r.right - r.left,
            height: r.bottom - r.top,
          })
        ) {
          const [d1, d2] = detour(a, b, r, bias);
          next.push(d1, d2);
          changed = true;
          placed = true;
          break;
        }
      }
      next.push(b);
      void placed;
    }
    path = collapseCollinear(next);
    if (!changed) break;
  }

  return path.slice(1, -1);
}

export interface StableRouteRequest extends RouteRequest {
  /** Stable identity for one connector (e.g. the arrow id). */
  key: string;
}

interface StableEntry {
  waypoints: Point[];
  bias: DetourEdge | null;
  startSide: AnchorSide | null;
  endSide: AnchorSide | null;
  obstacleCount: number;
}

function fullPath(start: Point, waypoints: Point[], end: Point): Point[] {
  return collapseCollinear([start, ...waypoints, end]);
}

/** Which expanded edge the route hugs, if any — the hysteresis memory. */
function detectBias(
  waypoints: Point[],
  obstacles: RouteObstacle[],
  clearance: number
): DetourEdge | null {
  for (const o of obstacles) {
    const r = expand(o, clearance);
    for (const p of waypoints) {
      if (Math.abs(p.y - r.top) < EPS) return "top";
      if (Math.abs(p.y - r.bottom) < EPS) return "bottom";
      if (Math.abs(p.x - r.left) < EPS) return "left";
      if (Math.abs(p.x - r.right) < EPS) return "right";
    }
  }
  return null;
}

/**
 * Hysteresis wrapper around routeOrthogonal. Remembers the last committed
 * topology per connector and keeps it while it stays valid, so small
 * pointer moves cannot flap the route between equivalent alternatives.
 * Switching happens only when the incumbent collides or the direct path
 * clears. The cache holds plain points (never element state), so it cannot
 * leak into undo, persistence, or collaboration.
 */
export function createStableRouter(maxEntries = 1000) {
  const memory = new Map<string, StableEntry>();

  function pathCollides(points: Point[], obstacles: RouteObstacle[], clearance: number): boolean {
    const expanded = obstacles.map((o) => expand(o, clearance));
    for (let i = 0; i + 1 < points.length; i++) {
      for (const r of expanded) {
        if (pointInExpanded(points[i], r) || pointInExpanded(points[i + 1], r)) continue;
        if (
          segmentHitsRect(points[i], points[i + 1], {
            x: r.left,
            y: r.top,
            width: r.right - r.left,
            height: r.bottom - r.top,
          })
        ) {
          return true;
        }
      }
    }
    return false;
  }

  return function routeStable(req: StableRouteRequest): Point[] {
    const clearance = req.clearance ?? 20;
    const obstacles = req.obstacles.filter((o) => o.width > 0 && o.height > 0);

    // Direct paths always win when clear, even over an incumbent detour.
    const directWaypoints =
      req.startSide && req.endSide
        ? collapseCollinear([
            req.start,
            ...baseWaypoints(req.start, req.end, req.startSide, req.endSide, clearance),
            req.end,
          ]).slice(1, -1)
        : [];
    const directFull = fullPath(req.start, directWaypoints, req.end);
    const directClean = !pathCollides(directFull, obstacles, clearance);
    if (directClean) {
      memory.set(req.key, {
        waypoints: directWaypoints,
        bias: null,
        startSide: req.startSide,
        endSide: req.endSide,
        obstacleCount: obstacles.length,
      });
      if (memory.size > maxEntries) memory.clear();
      return directWaypoints;
    }

    // Otherwise keep the incumbent side while it still yields a clean path.
    const prev = memory.get(req.key);
    if (
      prev &&
      prev.bias &&
      prev.startSide === req.startSide &&
      prev.endSide === req.endSide &&
      prev.obstacleCount === obstacles.length
    ) {
      const biased = routeOrthogonal(req, prev.bias);
      if (!pathCollides(fullPath(req.start, biased, req.end), obstacles, clearance)) {
        memory.set(req.key, { ...prev, waypoints: biased });
        return biased;
      }
    }

    const fresh = routeOrthogonal(req);
    memory.set(req.key, {
      waypoints: fresh,
      bias: detectBias(fresh, obstacles, clearance),
      startSide: req.startSide,
      endSide: req.endSide,
      obstacleCount: obstacles.length,
    });
    if (memory.size > maxEntries) memory.clear();
    return fresh;
  };
}

export interface WaypointRouteRequest extends RouteRequest {
  /** Pinned user waypoints, in path order. Spliced into the routed path. */
  waypoints?: Point[];
  /** Straight routing: direct polyline through the waypoints. */
  straight?: boolean;
}

/** Route with pinned user waypoints: compute the base route, then splice each
 *  waypoint into its nearest segment, preserving user order. Waypoints survive
 *  node moves unchanged (they are absolute); the legs around them re-route. */
export function routeThroughWaypoints(
  req: WaypointRouteRequest,
  routeBase: (r: RouteRequest) => Point[] = routeOrthogonal
): Point[] {
  const { start, end, waypoints = [] } = req;
  if (waypoints.length === 0) {
    if (req.straight) return [];
    return routeBase(req);
  }
  if (req.straight) {
    return fullPath(start, [...waypoints], end).slice(1, -1);
  }
  let path = fullPath(start, routeBase(req), end);
  for (const w of waypoints) {
    path = spliceWaypoint(path, w).path;
  }
  return collapseCollinear(path).slice(1, -1);
}

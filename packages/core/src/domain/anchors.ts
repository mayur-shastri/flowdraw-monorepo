import { DrawElement, Point } from "./model.js";

export type AnchorSide = "top" | "bottom" | "left" | "right";

export interface AnchorQuery {
  /** Stored side (local frame, as recorded at creation). Wins over angle. */
  side?: AnchorSide | null;
  /** Stored pointer angle from the shape center. Used when no side exists. */
  angle?: number;
  /** Pointer to aim at when neither side nor angle exists (legacy arrows). */
  toward?: Point | null;
}

/**
 * Which side of a shape a pointer favors, from the shape center.
 * Matches the historical creation-time heuristic; kept as the single copy.
 */
export function inferSide(element: DrawElement, point: Point): AnchorSide {
  const cx = element.x + element.width / 2;
  const cy = element.y + element.height / 2;
  const dx = point.x - cx;
  const dy = point.y - cy;
  if (Math.abs(dx) > Math.abs(dy)) {
    return dx > 0 ? "right" : "left";
  }
  return dy > 0 ? "bottom" : "top";
}

const SIDE_DIRS: Record<AnchorSide, [number, number]> = {
  top: [0, -1],
  bottom: [0, 1],
  left: [-1, 0],
  right: [1, 0],
};

type Vec = [number, number];

/** Smallest positive ray parameter hitting the polygon, or null. */
function rayPolygon(verts: Vec[], dx: number, dy: number): Vec | null {
  let best: Vec | null = null;
  let bestT = Infinity;
  const n = verts.length;
  for (let i = 0; i < n; i++) {
    const [ax, ay] = verts[i];
    const [bx, by] = verts[(i + 1) % n];
    const ex = bx - ax;
    const ey = by - ay;
    const det = ex * dy - dx * ey;
    if (Math.abs(det) < 1e-12) continue; // parallel
    const t = (-ax * ey + ex * ay) / det;
    const s = (dx * ay - ax * dy) / det;
    if (t > 1e-9 && s >= -1e-9 && s <= 1 + 1e-9 && t < bestT) {
      bestT = t;
      best = [dx * t, dy * t];
    }
  }
  return best;
}

/**
 * Single source of truth for connector attachment points. Computes the
 * boundary point of a shape along a direction in its LOCAL frame (sides are
 * stored unrotated), then rotates the result by the shape's angle.
 *
 * Rectangle/diamond/rhombus resolve by ray-casting against their real
 * rendered polygons; ellipses use the analytic boundary; every other type
 * falls back to the bounding box. Zero-size shapes resolve to the center.
 */
export function resolveAnchor(shape: DrawElement, query: AnchorQuery): Point {
  const { x, y, width, height, angle = 0 } = shape;
  const cx = x + width / 2;
  const cy = y + height / 2;
  if (width <= 0 || height <= 0) return { x: cx, y: cy };

  let dir: Vec;
  if (query.side) {
    dir = SIDE_DIRS[query.side];
  } else if (query.angle !== undefined) {
    dir = [Math.cos(query.angle), Math.sin(query.angle)];
  } else if (query.toward) {
    // Unrotate the pointer into the local frame before aiming.
    const lx = query.toward.x - cx;
    const ly = query.toward.y - cy;
    const c = Math.cos(-angle);
    const s = Math.sin(-angle);
    const ux = lx * c - ly * s;
    const uy = lx * s + ly * c;
    const m = Math.hypot(ux, uy);
    dir = m < 1e-9 ? [1, 0] : [ux / m, uy / m];
  } else {
    dir = [1, 0];
  }

  const [dx, dy] = dir;
  const hw = width / 2;
  const hh = height / 2;
  let local: Vec | null = null;

  if (shape.type === "ellipse") {
    const denom = Math.sqrt((dx * dx) / (hw * hw) + (dy * dy) / (hh * hh));
    if (denom > 1e-12) {
      const t = 1 / denom;
      local = [dx * t, dy * t];
    }
  } else if (shape.type === "diamond") {
    local = rayPolygon(
      [
        [0, -hh],
        [hw, 0],
        [0, hh],
        [-hw, 0],
      ],
      dx,
      dy
    );
  } else if (shape.type === "rhombus") {
    // Matches renderRhombus: parallelogram skewed by 25% of the width.
    const skew = width * 0.25;
    local = rayPolygon(
      [
        [-hw + skew, -hh],
        [hw, -hh],
        [hw - skew, hh],
        [-hw, hh],
      ],
      dx,
      dy
    );
  } else {
    local = rayPolygon(
      [
        [-hw, -hh],
        [hw, -hh],
        [hw, hh],
        [-hw, hh],
      ],
      dx,
      dy
    );
  }
  const [lx, ly] = local ?? [0, 0];

  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return { x: cx + lx * c - ly * s, y: cy + lx * s + ly * c };
}

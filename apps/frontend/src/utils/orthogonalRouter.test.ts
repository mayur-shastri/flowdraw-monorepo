import { describe, it, expect } from "vitest";
import {
  routeOrthogonal,
  routeThroughWaypoints,
  createStableRouter,
  collapseCollinear,
  segmentHitsRect,
  type RouteObstacle,
} from "./orthogonalRouter";
import { resolveAnchor } from "./anchors";
import type { DrawElement } from "../types";

function testRect(id: string, x: number, y: number, w: number, h: number): DrawElement {
  return {
    id,
    type: "rectangle",
    x,
    y,
    width: w,
    height: h,
    angle: 0,
    style: {
      strokeColor: "#000",
      backgroundColor: "transparent",
      strokeWidth: 2,
      fillStyle: "solid",
      opacity: 100,
    },
    isSelected: false,
    connectionIds: [],
    version: new Date(0),
    isDeleted: false,
    versionNonce: 0,
  } as DrawElement;
}

const box = (x: number, y: number, width: number, height: number): RouteObstacle => ({
  x,
  y,
  width,
  height,
});

describe("routeOrthogonal base patterns", () => {
  it("routes vertical-to-vertical with the established elbow", () => {
    const waypoints = routeOrthogonal({
      start: { x: 100, y: 100 },
      end: { x: 300, y: 150 },
      startSide: "bottom",
      endSide: "top",
      obstacles: [],
    });
    expect(waypoints).toEqual([
      { x: 100, y: 120 },
      { x: 200, y: 120 },
      { x: 200, y: 130 },
      { x: 300, y: 130 },
    ]);
  });

  it("falls back to a straight line when a side is missing", () => {
    expect(
      routeOrthogonal({
        start: { x: 0, y: 0 },
        end: { x: 100, y: 100 },
        startSide: null,
        endSide: null,
        obstacles: [],
      })
    ).toEqual([]);
  });
});

describe("collapseCollinear", () => {
  it("drops middle points on straight runs and duplicates", () => {
    expect(
      collapseCollinear([
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 20, y: 0 },
        { x: 20, y: 0 },
        { x: 20, y: 30 },
      ])
    ).toEqual([
      { x: 0, y: 0 },
      { x: 20, y: 0 },
      { x: 20, y: 30 },
    ]);
  });
});

describe("obstacle avoidance", () => {
  it("detours around a box blocking the corridor", () => {
    const obstacle = box(80, 30, 40, 40);
    const waypoints = routeOrthogonal({
      start: { x: 0, y: 50 },
      end: { x: 200, y: 50 },
      startSide: "right",
      endSide: "left",
      obstacles: [obstacle],
      clearance: 20,
    });
    const full = [{ x: 0, y: 50 }, ...waypoints, { x: 200, y: 50 }];
    // Every segment is axis-aligned.
    for (let i = 0; i + 1 < full.length; i++) {
      const a = full[i];
      const b = full[i + 1];
      expect(a.x === b.x || a.y === b.y).toBe(true);
    }
    // No segment crosses the obstacle expanded by the clearance.
    const expanded = box(60, 10, 80, 80);
    for (let i = 0; i + 1 < full.length; i++) {
      expect(segmentHitsRect(full[i], full[i + 1], expanded)).toBe(false);
    }
    // Detour stays bounded: at most one box-around.
    expect(waypoints.length).toBeLessThanOrEqual(6);
  });

  it("leaves clean paths untouched", () => {
    const waypoints = routeOrthogonal({
      start: { x: 0, y: 0 },
      end: { x: 200, y: 0 },
      startSide: "right",
      endSide: "left",
      obstacles: [box(80, 100, 40, 40)],
    });
    // Straight corridor: no detour inserted.
    for (const w of waypoints) {
      expect(w.y).toBe(0);
    }
  });
});

describe("stability", () => {
  it("keeps the same detour side under sub-pixel perturbation", () => {
    const routeStable = createStableRouter();
    const base = {
      key: "conn-1",
      start: { x: 0, y: 50 },
      end: { x: 200, y: 50 },
      startSide: "right" as const,
      endSide: "left" as const,
      obstacles: [box(80, 30, 40, 40)],
      clearance: 20,
    };
    const expanded = box(60, 10, 80, 80);
    const top = expanded.y;
    const bottom = expanded.y + expanded.height;
    const seenSides = new Set<string>();
    for (let dx = -2; dx <= 2; dx++) {
      for (let dy = -2; dy <= 2; dy++) {
        const wps = routeStable({
          ...base,
          start: { x: base.start.x + dx * 0.5, y: base.start.y + dy * 0.5 },
        });
        expect(wps.length).toBeGreaterThan(0);
        expect(wps.length).toBeLessThanOrEqual(6);
        // Every waypoint hugs the same side of the obstacle: no top/bottom flip.
        for (const w of wps) {
          if (Math.abs(w.y - top) < 1) seenSides.add("top");
          else if (Math.abs(w.y - bottom) < 1) seenSides.add("bottom");
        }
        const full = [{ x: base.start.x + dx * 0.5, y: base.start.y + dy * 0.5 }, ...wps, base.end];
        for (let i = 0; i + 1 < full.length; i++) {
          expect(segmentHitsRect(full[i], full[i + 1], expanded)).toBe(false);
        }
      }
    }
    expect(seenSides.size).toBe(1);
  });

  it("re-routes when the incumbent collides and takes direct when clear", () => {
    const routeStable = createStableRouter();
    const blocked = {
      key: "conn-2",
      start: { x: 0, y: 50 },
      end: { x: 200, y: 50 },
      startSide: "right" as const,
      endSide: "left" as const,
      obstacles: [box(80, 30, 40, 40)],
      clearance: 20,
    };
    const detoured = routeStable(blocked);
    expect(detoured.length).toBeGreaterThan(0);
    // Obstacle moves away: the direct path wins over the incumbent detour.
    const cleared = routeStable({ ...blocked, obstacles: [] });
    expect(cleared.length).toBeLessThanOrEqual(detoured.length);
    // Obstacle returns on top of the direct path: fresh detour, still valid.
    const reblocked = routeStable(blocked);
    const full = [blocked.start, ...reblocked, blocked.end];
    for (let i = 0; i + 1 < full.length; i++) {
      expect(segmentHitsRect(full[i], full[i + 1], box(60, 10, 80, 80))).toBe(false);
    }
  });

  it("routes validly with the target in all four quadrants", () => {
    const routeStable = createStableRouter();
    const obstacle = box(80, -20, 40, 120);
    const configs = [
      { start: { x: 0, y: 0 }, end: { x: 200, y: 60 }, startSide: "right", endSide: "left" },
      { start: { x: 200, y: 0 }, end: { x: 0, y: 60 }, startSide: "left", endSide: "right" },
      { start: { x: 0, y: 100 }, end: { x: 200, y: 0 }, startSide: "right", endSide: "top" },
      { start: { x: 0, y: 0 }, end: { x: 200, y: 100 }, startSide: "right", endSide: "top" },
    ] as const;
    configs.forEach(({ start, end, startSide, endSide }, i) => {
      const req = { key: `quad-${i}`, start, end, startSide, endSide, obstacles: [obstacle], clearance: 20 };
      const wps = routeStable(req);
      const full = [start, ...wps, end];
      for (let j = 0; j + 1 < full.length; j++) {
        const a = full[j];
        const b = full[j + 1];
        expect(a.x === b.x || a.y === b.y).toBe(true);
        expect(segmentHitsRect(a, b, box(60, -40, 80, 160))).toBe(false);
      }
      // Deterministic and perturbation-stable in count.
      expect(routeStable(req)).toEqual(wps);
      const wobbled = routeStable({
        ...req,
        start: { x: start.x + 0.5, y: start.y - 0.5 },
      });
      expect(wobbled.length).toBe(wps.length);
    });
  });

  it("keeps routes valid while a connected shape circles another", () => {
    // Render-time composition: resolveAnchor feeds the stable router exactly
    // as renderArrow calls them, while the target moves through 8 positions.
    const routeStable = createStableRouter();
    const source = testRect("src", -50, -50, 100, 100);
    for (let k = 0; k < 8; k++) {
      const a = (k * Math.PI) / 4;
      const tx = Math.round(260 * Math.cos(a));
      const ty = Math.round(260 * Math.sin(a));
      const target = testRect("dst", tx - 50, ty - 50, 100, 100);
      const startAnchor = resolveAnchor(source, { side: "right" });
      const endAnchor = resolveAnchor(target, { side: "left" });
      const start = { x: startAnchor.x + 20, y: startAnchor.y };
      const end = { x: endAnchor.x - 20, y: endAnchor.y };
      const wps = routeStable({
        key: "sweep",
        start,
        end,
        startSide: "right",
        endSide: "left",
        obstacles: [],
      });
      const full = [start, ...wps, end];
      for (let i = 0; i + 1 < full.length; i++) {
        expect(full[i].x === full[i + 1].x || full[i].y === full[i + 1].y).toBe(true);
      }
      expect(wps.length).toBeLessThanOrEqual(6);
      expect(routeStable({ key: "sweep", start, end, startSide: "right", endSide: "left", obstacles: [] })).toEqual(wps);
    }
  });

  it("is deterministic for identical input", () => {
    const req = {
      start: { x: 0, y: 50 },
      end: { x: 200, y: 120 },
      startSide: "right" as const,
      endSide: "left" as const,
      obstacles: [box(80, 30, 40, 40)],
    };
    expect(routeOrthogonal(req)).toEqual(routeOrthogonal(req));
  });
});

describe("routeThroughWaypoints", () => {
  const base = {
    start: { x: 0, y: 50 },
    end: { x: 200, y: 50 },
    startSide: "right" as const,
    endSide: "left" as const,
    obstacles: [] as RouteObstacle[],
  };

  it("delegates to the base router when there are no waypoints", () => {
    expect(routeThroughWaypoints(base)).toEqual(routeOrthogonal(base));
  });

  it("splices one user waypoint into the path in order", () => {
    // Base route here is a straight horizontal run: start -> ... -> end.
    const wps = routeThroughWaypoints({ ...base, waypoints: [{ x: 100, y: 90 }] });
    const full = [base.start, ...wps, base.end];
    expect(full).toContainEqual({ x: 100, y: 90 });
    // Waypoint sits between start and end legs.
    const idx = full.findIndex((p) => p.x === 100 && p.y === 90);
    expect(idx).toBeGreaterThan(0);
    expect(idx).toBeLessThan(full.length - 1);
  });

  it("keeps multiple waypoints in user order", () => {
    const wps = routeThroughWaypoints({
      ...base,
      waypoints: [
        { x: 60, y: 90 },
        { x: 140, y: 10 },
      ],
    });
    const full = [base.start, ...wps, base.end];
    const i1 = full.findIndex((p) => p.x === 60 && p.y === 90);
    const i2 = full.findIndex((p) => p.x === 140 && p.y === 10);
    expect(i1).toBeGreaterThanOrEqual(0);
    expect(i2).toBeGreaterThanOrEqual(0);
    expect(i1).toBeLessThan(i2);
  });

  it("drops a waypoint that exactly duplicates a routed vertex", () => {
    const baseWps = routeOrthogonal(base);
    const dup = [base.start, ...baseWps, base.end][1];
    const wps = routeThroughWaypoints({ ...base, waypoints: [{ ...dup }] });
    const full = [base.start, ...wps, base.end];
    expect(full.filter((p) => p.x === dup.x && p.y === dup.y)).toHaveLength(1);
  });

  it("straight mode returns the direct polyline through the waypoints", () => {
    const wps = routeThroughWaypoints({
      ...base,
      straight: true,
      waypoints: [
        { x: 60, y: 90 },
        { x: 140, y: 10 },
      ],
    });
    expect(wps).toEqual([
      { x: 60, y: 90 },
      { x: 140, y: 10 },
    ]);
  });

  it("straight mode with no waypoints returns no intermediate points", () => {
    expect(routeThroughWaypoints({ ...base, straight: true })).toEqual([]);
  });
});

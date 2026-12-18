import { describe, expect, it } from "vitest";
import {
  applyShapePatches,
  findArrowEndpointHandleAt,
  findWaypointHandleAt,
  nearestPathSegment,
  nearestSegmentIndex,
  reassignEndpoint,
  spliceWaypoint,
  waypointInsertSlot,
} from "./connectionEdit";
import type { ArrowElement, Connection, DrawElement, Point } from "../types";

function shape(id: string, x: number, y: number, w: number, h: number): DrawElement {
  return {
    id,
    type: "rectangle",
    x,
    y,
    width: w,
    height: h,
    angle: 0,
    style: {},
    isSelected: false,
  } as DrawElement;
}

function arrow(overrides: Partial<ArrowElement> = {}): ArrowElement {
  return {
    id: "a1",
    type: "arrow",
    x: 0,
    y: 0,
    width: 0,
    height: 0,
    angle: 0,
    style: {},
    isSelected: false,
    startPoint: { x: 0, y: 0 },
    endPoint: { x: 100, y: 100 },
    connectionId: "c1",
    startSide: null,
    endSide: null,
    direction: "right",
    ...overrides,
  } as ArrowElement;
}

function conn(overrides: Partial<Connection> = {}): Connection {
  return {
    id: "c1",
    arrowElementId: "a1",
    startElementId: undefined,
    endElementId: undefined,
    startAngle: undefined,
    endAngle: undefined,
    ...overrides,
  } as Connection;
}

describe("reassignEndpoint", () => {
  const rectA = shape("A", 0, 0, 100, 100);
  const rectB = shape("B", 300, 300, 100, 100);
  const elements = [rectA, rectB, arrow()];

  it("attaches a free end: sets point, side, id, angle, and adds the shape patch", () => {
    const snap: Point = { x: 150, y: 50 };
    const { arrow: next, connection, shapePatches } = reassignEndpoint(
      arrow(),
      conn(),
      "start",
      { point: snap, elementId: "A" },
      elements
    );
    expect(next.startPoint).toEqual(snap);
    expect(next.startSide).toBe("right");
    expect(connection.startElementId).toBe("A");
    expect(connection.startAngle).toBeCloseTo(Math.atan2(0, 100), 10);
    // Other end untouched.
    expect(next.endPoint).toEqual({ x: 100, y: 100 });
    expect(next.endSide).toBeNull();
    expect(connection.endElementId).toBeUndefined();
    expect(shapePatches).toEqual([{ id: "A", connectionId: "c1", add: true }]);
  });

  it("detaches an attached end: clears side/id/angle and removes the stale patch", () => {
    const attached = arrow({ startSide: "right" });
    const attachedConn = conn({ startElementId: "A", startAngle: 0 });
    const { arrow: next, connection, shapePatches } = reassignEndpoint(
      attached,
      attachedConn,
      "start",
      { point: { x: 500, y: 500 } },
      elements
    );
    expect(next.startPoint).toEqual({ x: 500, y: 500 });
    expect(next.startSide).toBeNull();
    expect(connection.startElementId).toBeUndefined();
    expect(connection.startAngle).toBeUndefined();
    expect(shapePatches).toEqual([{ id: "A", connectionId: "c1", add: false }]);
    // Other end untouched.
    expect(next.endPoint).toEqual({ x: 100, y: 100 });
  });

  it("reattaches A -> B: removes A patch, adds B patch, keeps the far end", () => {
    const attached = arrow({ startSide: "right", endSide: "left" });
    const attachedConn = conn({
      startElementId: "A",
      startAngle: 0,
      endElementId: "B",
      endAngle: 1,
    });
    const { arrow: next, connection, shapePatches } = reassignEndpoint(
      attached,
      attachedConn,
      "start",
      { point: { x: 290, y: 350 }, elementId: "B" },
      elements
    );
    expect(next.startSide).toBe("left");
    expect(connection.startElementId).toBe("B");
    expect(shapePatches).toEqual([
      { id: "A", connectionId: "c1", add: false },
      { id: "B", connectionId: "c1", add: true },
    ]);
    // Far end fully preserved.
    expect(next.endSide).toBe("left");
    expect(connection.endElementId).toBe("B");
    expect(connection.endAngle).toBe(1);
  });

  it("dropping on the same shape issues no patches", () => {
    const attachedConn = conn({ startElementId: "A", startAngle: 0 });
    const { shapePatches } = reassignEndpoint(
      arrow(),
      attachedConn,
      "start",
      { point: { x: 120, y: 50 }, elementId: "A" },
      elements
    );
    expect(shapePatches).toEqual([]);
  });

  it("unknown element id degrades to a free point, still clearing the old patch", () => {
    const attachedConn = conn({ startElementId: "A", startAngle: 0 });
    const { arrow: next, connection, shapePatches } = reassignEndpoint(
      arrow(),
      attachedConn,
      "start",
      { point: { x: 1, y: 1 }, elementId: "ghost" },
      elements
    );
    expect(next.startSide).toBeNull();
    expect(connection.startElementId).toBeUndefined();
    expect(shapePatches).toEqual([{ id: "A", connectionId: "c1", add: false }]);
  });
});

describe("applyShapePatches", () => {
  it("adds without duplicating and removes cleanly", () => {
    const els = [shape("A", 0, 0, 10, 10)];
    const added = applyShapePatches(els, [{ id: "A", connectionId: "c1", add: true }]);
    expect(added[0].connectionIds).toEqual(["c1"]);
    const dup = applyShapePatches(added, [{ id: "A", connectionId: "c1", add: true }]);
    expect(dup[0].connectionIds).toEqual(["c1"]);
    const removed = applyShapePatches(dup, [{ id: "A", connectionId: "c1", add: false }]);
    expect(removed[0].connectionIds).toEqual([]);
  });
});

describe("nearestSegmentIndex / spliceWaypoint", () => {
  const path: Point[] = [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 100 },
  ];

  it("finds the nearest segment", () => {
    expect(nearestSegmentIndex(path, { x: 50, y: 2 })).toBe(0);
    expect(nearestSegmentIndex(path, { x: 102, y: 60 })).toBe(1);
  });

  it("splices into the nearest segment, preserving order", () => {
    const { path: next, index } = spliceWaypoint(path, { x: 102, y: 60 });
    expect(index).toBe(2);
    expect(next).toEqual([
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 102, y: 60 },
      { x: 100, y: 100 },
    ]);
    // Input untouched.
    expect(path).toHaveLength(3);
  });

  it("handles a degenerate path by appending", () => {
    const { path: next, index } = spliceWaypoint([{ x: 1, y: 1 }], { x: 2, y: 2 });
    expect(index).toBe(1);
    expect(next).toEqual([
      { x: 1, y: 1 },
      { x: 2, y: 2 },
    ]);
  });
});

describe("endpoint / waypoint hit-testing", () => {
  it("prefers the start handle when both match (shared point)", () => {
    const p = { x: 10, y: 10 };
    expect(findArrowEndpointHandleAt(p, p, { x: 12, y: 10 }, 5)).toBe("start");
  });

  it("returns the end handle and null away from both", () => {
    const start = { x: 0, y: 0 };
    const end = { x: 100, y: 0 };
    expect(findArrowEndpointHandleAt(start, end, { x: 98, y: 0 }, 5)).toBe("end");
    expect(findArrowEndpointHandleAt(start, end, { x: 50, y: 0 }, 5)).toBeNull();
  });

  it("finds a waypoint handle index, -1 when none or no waypoints", () => {
    const wps = [
      { x: 30, y: 30 },
      { x: 60, y: 60 },
    ];
    expect(findWaypointHandleAt(wps, { x: 61, y: 59 }, 5)).toBe(1);
    expect(findWaypointHandleAt(wps, { x: 0, y: 0 }, 5)).toBe(-1);
    expect(findWaypointHandleAt(undefined, { x: 30, y: 30 }, 5)).toBe(-1);
  });
});

describe("nearestPathSegment", () => {
  const path: Point[] = [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 100 },
  ];

  it("returns the nearest segment inside the radius", () => {
    expect(nearestPathSegment(path, { x: 50, y: 3 }, 10)).toBe(0);
    expect(nearestPathSegment(path, { x: 103, y: 60 }, 10)).toBe(1);
  });

  it("returns -1 outside the radius or for degenerate paths", () => {
    expect(nearestPathSegment(path, { x: 50, y: 30 }, 10)).toBe(-1);
    expect(nearestPathSegment([{ x: 1, y: 1 }], { x: 1, y: 1 }, 10)).toBe(-1);
  });
});

describe("waypointInsertSlot", () => {
  const start = { x: 0, y: 0 };
  const end = { x: 200, y: 0 };

  it("inserts into the empty leg", () => {
    expect(waypointInsertSlot(start, [], end, { x: 100, y: 5 })).toBe(0);
  });

  it("picks the nearest leg, preserving waypoint order", () => {
    const wps = [{ x: 100, y: 0 }];
    // Near the first leg.
    expect(waypointInsertSlot(start, wps, end, { x: 50, y: 4 })).toBe(0);
    // Near the second leg.
    expect(waypointInsertSlot(start, wps, end, { x: 150, y: 4 })).toBe(1);
  });
});

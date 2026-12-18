import { describe, expect, it } from "vitest";
import { dashPattern } from "./dashPattern";
import { computeArrowPath, pathMidpoint } from "./renderArrow";
import type { ArrowElement, Connection, DrawElement } from "../../types";

function freeArrow(overrides: Partial<ArrowElement> = {}): ArrowElement {
  return {
    id: "a1",
    type: "arrow",
    x: 0,
    y: 0,
    width: 200,
    height: 50,
    angle: 0,
    style: {},
    isSelected: false,
    startPoint: { x: 0, y: 25 },
    endPoint: { x: 200, y: 25 },
    connectionId: "missing-conn",
    startSide: null,
    endSide: null,
    direction: "right",
    ...overrides,
  } as ArrowElement;
}

describe("dashPattern", () => {
  it("returns empty dashes for solid/undefined", () => {
    expect(dashPattern(undefined, 2)).toEqual([]);
    expect(dashPattern("solid", 2)).toEqual([]);
  });

  it("scales dashed/dotted patterns with stroke width", () => {
    expect(dashPattern("dashed", 2)).toEqual([14, 9]);
    expect(dashPattern("dotted", 3)).toEqual([4.5, 10.5]);
  });
});

describe("pathMidpoint", () => {
  it("handles degenerate input", () => {
    expect(pathMidpoint([])).toEqual({ x: 0, y: 0 });
    expect(pathMidpoint([{ x: 3, y: 4 }])).toEqual({ x: 3, y: 4 });
    expect(
      pathMidpoint([
        { x: 1, y: 1 },
        { x: 1, y: 1 },
      ])
    ).toEqual({ x: 1, y: 1 });
  });

  it("finds the arc-length midpoint across uneven legs", () => {
    const mid = pathMidpoint([
      { x: 0, y: 0 },
      { x: 90, y: 0 },
      { x: 90, y: 10 },
    ]);
    expect(mid.x).toBeCloseTo(50, 9);
    expect(mid.y).toBeCloseTo(0, 9);
  });
});

describe("computeArrowPath", () => {
  const elements: DrawElement[] = [];
  const connections: Connection[] = [];

  it("returns the straight chord for curved routing with waypoints", () => {
    const path = computeArrowPath(
      freeArrow({
        routing: "curved",
        waypoints: [
          { x: 60, y: 90 },
          { x: 140, y: 10 },
        ],
      }),
      connections,
      elements
    );
    expect(path).toEqual([
      { x: 0, y: 25 },
      { x: 60, y: 90 },
      { x: 140, y: 10 },
      { x: 200, y: 25 },
    ]);
  });

  it("returns direct endpoints for straight routing without waypoints", () => {
    const path = computeArrowPath(
      freeArrow({ routing: "straight" }),
      connections,
      elements
    );
    expect(path).toEqual([
      { x: 0, y: 25 },
      { x: 200, y: 25 },
    ]);
  });

  it("routes orthogonal by default, bending across sides", () => {
    const path = computeArrowPath(
      freeArrow({ startSide: "bottom", endSide: "top" }),
      connections,
      elements
    );
    expect(path.length).toBeGreaterThan(2);
    expect(path[0]).toEqual({ x: 0, y: 25 });
    expect(path[path.length - 1]).toEqual({ x: 200, y: 25 });
  });
});

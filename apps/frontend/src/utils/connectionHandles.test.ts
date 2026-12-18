import { describe, it, expect } from "vitest";
import { inferSide, resolveAnchor, type AnchorSide } from "./anchors";
import { findConnectionHandleAt, getConnectionHandlePositions, shouldCommitArrow } from "./connectionHandles";
import type { DrawElement, Point } from "../types";

function shape(
  type: DrawElement["type"],
  x: number,
  y: number,
  width: number,
  height: number
): DrawElement {
  return {
    id: "s1",
    type,
    x,
    y,
    width,
    height,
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

describe("inferSide", () => {
  const rect = shape("rectangle", 0, 0, 200, 100);
  it.each([
    [{ x: 300, y: 50 }, "right"],
    [{ x: -50, y: 50 }, "left"],
    [{ x: 100, y: 200 }, "bottom"],
    [{ x: 100, y: -50 }, "top"],
    [{ x: 100, y: 50 }, "top"], // degenerate center defaults to top
  ] as Array<[Point, AnchorSide]>)("maps %o to %s", (point, expected) => {
    expect(inferSide(rect, point)).toBe(expected);
  });
});

describe("getConnectionHandlePositions", () => {
  it("returns the four edge midpoints for a rectangle", () => {
    const positions = getConnectionHandlePositions(shape("rectangle", 0, 0, 200, 100));
    expect(positions).toEqual([
      { side: "top", position: { x: 100, y: 0 } },
      { side: "bottom", position: { x: 100, y: 100 } },
      { side: "left", position: { x: 0, y: 50 } },
      { side: "right", position: { x: 200, y: 50 } },
    ]);
  });

  it("returns an empty list for non-connectable types", () => {
    expect(getConnectionHandlePositions(shape("arrow", 0, 0, 200, 100))).toEqual([]);
    expect(getConnectionHandlePositions(shape("text", 0, 0, 200, 100))).toEqual([]);
  });
});

describe("findConnectionHandleAt", () => {
  const a = { ...shape("rectangle", 0, 0, 200, 100), id: "a" };
  const b = { ...shape("rectangle", 150, 0, 200, 100), id: "b" };

  it("hits a handle within radius", () => {
    const hit = findConnectionHandleAt([a], { x: 203, y: 52 }, 10);
    expect(hit).toEqual({ elementId: "a", side: "right", position: { x: 200, y: 50 } });
  });

  it("misses outside the radius", () => {
    expect(findConnectionHandleAt([a], { x: 230, y: 52 }, 10)).toBeNull();
  });

  it("prefers the topmost overlapping shape", () => {
    // b is later in the array, so it paints on top; its left handle is at (150, 50).
    const hit = findConnectionHandleAt([a, b], { x: 152, y: 50 }, 10);
    expect(hit?.elementId).toBe("b");
  });

  it("skips deleted shapes", () => {
    const deleted = { ...a, isDeleted: true };
    expect(findConnectionHandleAt([deleted], { x: 200, y: 50 }, 10)).toBeNull();
  });
});

describe("shouldCommitArrow", () => {
  const start = { x: 0, y: 0 };
  it("commits attached connectors regardless of length", () => {
    expect(shouldCommitArrow(start, { x: 1, y: 1 }, true, 4)).toBe(true);
  });
  it("commits drags longer than the minimum", () => {
    expect(shouldCommitArrow(start, { x: 10, y: 0 }, false, 4)).toBe(true);
  });
  it("drops accidental clicks with no attachment", () => {
    expect(shouldCommitArrow(start, { x: 1, y: 1 }, false, 4)).toBe(false);
  });
});

// Sanity: inferred sides resolve through the same anchor path used at render.
describe("inferSide + resolveAnchor agreement", () => {
  it("snaps back to the inferred edge", () => {
    const rect = shape("rectangle", 0, 0, 200, 100);
    const pointer = { x: 260, y: 40 };
    const side = inferSide(rect, pointer);
    expect(side).toBe("right");
    expect(resolveAnchor(rect, { side })).toEqual({ x: 200, y: 50 });
  });
});

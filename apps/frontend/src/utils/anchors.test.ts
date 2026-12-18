import { describe, it, expect } from "vitest";
import { resolveAnchor } from "./anchors";
import type { DrawElement } from "../types";

function shape(
  type: DrawElement["type"],
  x: number,
  y: number,
  width: number,
  height: number,
  angle = 0
): DrawElement {
  return {
    id: "s1",
    type,
    x,
    y,
    width,
    height,
    angle,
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

describe("resolveAnchor", () => {
  it("resolves rectangle sides to edge midpoints", () => {
    const rect = shape("rectangle", 0, 0, 200, 100);
    expect(resolveAnchor(rect, { side: "top" })).toEqual({ x: 100, y: 0 });
    expect(resolveAnchor(rect, { side: "bottom" })).toEqual({ x: 100, y: 100 });
    expect(resolveAnchor(rect, { side: "left" })).toEqual({ x: 0, y: 50 });
    expect(resolveAnchor(rect, { side: "right" })).toEqual({ x: 200, y: 50 });
  });

  it("resolves rectangle angles by ray casting to the box", () => {
    const rect = shape("rectangle", 0, 0, 200, 100);
    expect(resolveAnchor(rect, { angle: 0 })).toEqual({ x: 200, y: 50 });
    const pi = resolveAnchor(rect, { angle: Math.PI });
    expect(pi.x).toBeCloseTo(0, 6);
    expect(pi.y).toBeCloseTo(50, 6);
    expect(resolveAnchor(rect, { angle: Math.PI / 2 })).toEqual({ x: 100, y: 100 });
    // Diagonal of a 2:1 box hits the corner, not the edge midpoint.
    const corner = resolveAnchor(rect, { angle: Math.atan2(50, 100) });
    expect(corner.x).toBeCloseTo(200, 6);
    expect(corner.y).toBeCloseTo(100, 6);
  });

  it("resolves ellipse angles on the true ellipse, not the box", () => {
    const ellipse = shape("ellipse", 0, 0, 200, 100);
    expect(resolveAnchor(ellipse, { side: "right" })).toEqual({ x: 200, y: 50 });
    // 45 degrees on a 2:1 ellipse lands well inside the box corner (150, 100).
    const p = resolveAnchor(ellipse, { angle: Math.PI / 4 });
    expect(p.x).toBeCloseTo(144.72, 1);
    expect(p.y).toBeCloseTo(94.72, 1);
  });

  it("resolves diamond angles on diamond edges, not box corners", () => {
    const diamond = shape("diamond", 0, 0, 200, 100);
    expect(resolveAnchor(diamond, { side: "right" })).toEqual({ x: 200, y: 50 });
    // 45 degrees hits the diamond edge between the right and bottom vertices.
    const p = resolveAnchor(diamond, { angle: Math.PI / 4 });
    expect(p.x).toBeCloseTo(133.33, 1);
    expect(p.y).toBeCloseTo(83.33, 1);
  });

  it("resolves rhombus sides on the slanted edges", () => {
    const rhombus = shape("rhombus", 0, 0, 200, 100);
    // Right edge is slanted (skew = 25% of width), so the anchor sits left of x=200.
    expect(resolveAnchor(rhombus, { side: "right" })).toEqual({ x: 175, y: 50 });
    expect(resolveAnchor(rhombus, { side: "top" })).toEqual({ x: 100, y: 0 });
  });

  it("rotates anchors with the shape", () => {
    // 200x100 box rotated 90 degrees: local top edge points world-right.
    const rect = shape("rectangle", 0, 0, 200, 100, Math.PI / 2);
    const p = resolveAnchor(rect, { side: "top" });
    expect(p.x).toBeCloseTo(150, 6);
    expect(p.y).toBeCloseTo(50, 6);
  });

  it("falls back to the pointer direction when no side or angle is stored", () => {
    const rect = shape("rectangle", 0, 0, 200, 100);
    expect(resolveAnchor(rect, { toward: { x: 300, y: 50 } })).toEqual({
      x: 200,
      y: 50,
    });
    // Degenerate pointer at the center defaults to the right midpoint.
    expect(resolveAnchor(rect, { toward: { x: 100, y: 50 } })).toEqual({
      x: 200,
      y: 50,
    });
  });

  it("falls back to the box for freeform and text shapes", () => {
    const free = shape("freedraw", 0, 0, 200, 100);
    expect(resolveAnchor(free, { side: "left" })).toEqual({ x: 0, y: 50 });
    const text = shape("text", 0, 0, 200, 100);
    expect(resolveAnchor(text, { angle: 0 })).toEqual({ x: 200, y: 50 });
  });

  it("returns the center for zero-size shapes", () => {
    const dot = shape("rectangle", 10, 20, 0, 0);
    expect(resolveAnchor(dot, { side: "right" })).toEqual({ x: 10, y: 20 });
  });
});

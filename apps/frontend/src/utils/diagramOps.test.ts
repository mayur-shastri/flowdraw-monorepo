import { describe, expect, it } from "vitest";
import {
  alignElements,
  bboxOf,
  bboxUnion,
  bringForward,
  distributeElements,
  duplicateElements,
  frameDescendants,
  moveWithFrames,
  remapImportIds,
  resizeWithAspect,
  sendBackward,
  wrapInFrame,
  type Box,
} from "./diagramOps";
import type { Connection, DrawElement } from "../types";

let n = 0;
const idFactory = () => `n${++n}`;

const FULL_STYLE = {
  strokeColor: "#1e1e1e",
  backgroundColor: "transparent",
  strokeWidth: 2,
  fillStyle: "solid",
  opacity: 1,
} as const;

function rect(id: string, x: number, y: number, w = 100, h = 60): DrawElement {
  return {
    id,
    type: "rectangle",
    x,
    y,
    width: w,
    height: h,
    angle: 0,
    style: { ...FULL_STYLE },
    isSelected: false,
    connectionIds: [],
    version: 0,
    versionNonce: 0,
    isDeleted: false,
  } as DrawElement;
}

function arrow(
  id: string,
  connId: string,
  start: { x: number; y: number },
  end: { x: number; y: number },
  wps: Array<{ x: number; y: number }> = []
): DrawElement {
  return {
    id,
    type: "arrow",
    x: 0,
    y: 0,
    width: 0,
    height: 0,
    angle: 0,
    style: { ...FULL_STYLE },
    isSelected: false,
    startPoint: start,
    endPoint: end,
    connectionId: connId,
    startSide: null,
    endSide: null,
    direction: "right",
    waypoints: wps,
    connectionIds: [],
    version: 0,
    versionNonce: 0,
    isDeleted: false,
  } as DrawElement;
}

function conn(id: string, arrowId: string, start?: string, end?: string): Connection {
  return {
    id,
    arrowElementId: arrowId,
    startElementId: start,
    endElementId: end,
    version: 0,
    isDeleted: false,
    versionNonce: 0,
  } as Connection;
}

describe("bbox helpers", () => {
  it("unions boxes and handles empties", () => {
    expect(bboxUnion([])).toBeNull();
    expect(
      bboxUnion([bboxOf(rect("a", 0, 0)), bboxOf(rect("b", 50, 40, 100, 60))])
    ).toEqual({ x: 0, y: 0, width: 150, height: 100 });
  });
});

describe("alignElements", () => {
  const els = [rect("a", 0, 0), rect("b", 200, 100), rect("c", 500, 0)];

  it("aligns left edges to the union edge", () => {
    const next = alignElements(els, ["a", "b", "c"], "left");
    expect(next.map((el) => el.x)).toEqual([0, 0, 0]);
    expect(next.map((el) => el.y)).toEqual([0, 100, 0]);
  });

  it("centers horizontally on the union center", () => {
    const next = alignElements(els, ["a", "b"], "center-x");
    // union a+b: x 0..300, center 150
    expect(next[0].x).toBe(100); // a: 100..200
    expect(next[1].x).toBe(100); // b: 100..200
  });

  it("needs at least two targets", () => {
    expect(alignElements(els, ["a"], "left")).toBe(els);
  });
});

describe("distributeElements", () => {
  it("evens out horizontal gaps", () => {
    const els = [rect("a", 0, 0, 100), rect("b", 150, 0, 100), rect("c", 400, 0, 100)];
    const next = distributeElements(els, ["a", "b", "c"], "horizontal");
    // span 0..500, sizes 300, gap (500-300)/2 = 100
    expect(next.find((el) => el.id === "b")!.x).toBe(200);
    expect(next.find((el) => el.id === "c")!.x).toBe(400);
  });

  it("is a no-op for fewer than three", () => {
    const els = [rect("a", 0, 0), rect("b", 200, 0)];
    expect(distributeElements(els, ["a", "b"], "horizontal")).toBe(els);
  });
});

describe("z-order", () => {
  const els = [rect("a", 0, 0), rect("b", 0, 0), rect("c", 0, 0)];

  it("brings forward one step, stably", () => {
    expect(bringForward(els, ["a"]).map((el) => el.id)).toEqual(["b", "a", "c"]);
    expect(bringForward(els, ["a", "b"]).map((el) => el.id)).toEqual(["c", "a", "b"]);
  });

  it("sends backward one step, stably", () => {
    expect(sendBackward(els, ["c"]).map((el) => el.id)).toEqual(["a", "c", "b"]);
    expect(sendBackward(els, ["b", "c"]).map((el) => el.id)).toEqual(["b", "c", "a"]);
  });

  it("topmost / bottommost selections stay put", () => {
    expect(bringForward(els, ["c"]).map((el) => el.id)).toEqual(["a", "b", "c"]);
    expect(sendBackward(els, ["a"]).map((el) => el.id)).toEqual(["a", "b", "c"]);
  });
});

describe("duplicateElements", () => {
  it("copies shapes with fresh ids and offset, selecting the copies", () => {
    const els = [rect("a", 10, 20), rect("b", 300, 300)];
    const { elements, newIds } = duplicateElements(els, [], ["a"], idFactory);
    expect(newIds).toHaveLength(1);
    const copy = elements.find((el) => el.id === newIds[0])!;
    expect(copy.x).toBe(34);
    expect(copy.y).toBe(44);
    expect(copy.isSelected).toBe(true);
    expect(elements.find((el) => el.id === "a")!.isSelected).toBe(false);
  });

  it("rewires in-set relationships and shifts arrow geometry", () => {
    n = 100;
    const els = [
      rect("a", 0, 0),
      rect("b", 300, 0),
      arrow("arr", "c1", { x: 100, y: 30 }, { x: 300, y: 30 }, [{ x: 200, y: 100 }]),
    ];
    const conns = [conn("c1", "arr", "a", "b")];
    const { elements, connections, newIds } = duplicateElements(els, conns, ["a", "b", "arr"], idFactory);
    expect(newIds).toHaveLength(3);
    const newArrow = elements.find((el) => el.type === "arrow" && newIds.includes(el.id))!;
    expect(newArrow.type).toBe("arrow");
    const arr = newArrow as DrawElement & { startPoint: { x: number; y: number } };
    expect(arr.startPoint).toEqual({ x: 124, y: 54 });
    const newConn = connections.find((c) => c.arrowElementId === newArrow.id)!;
    const idMap = new Map(newIds.map((id, i) => [["a", "b", "arr"][i], id]));
    expect(newConn.startElementId).toBe(idMap.get("a"));
    expect(newConn.endElementId).toBe(idMap.get("b"));
  });

  it("keeps external attachments on the originals", () => {
    n = 200;
    const els = [rect("a", 0, 0), arrow("arr", "c1", { x: 100, y: 30 }, { x: 300, y: 30 })];
    const conns = [conn("c1", "arr", "a", undefined)];
    const { elements, connections } = duplicateElements(els, conns, ["arr"], idFactory);
    const newConn = connections.find((c) => c.id !== "c1")!;
    expect(newConn.startElementId).toBe("a");
    const host = elements.find((el) => el.id === "a")!;
    expect(host.connectionIds).toContain(newConn.id);
  });
});

describe("frames", () => {
  it("wraps a selection below its members and lists children", () => {
    const els = [rect("a", 0, 0), rect("b", 200, 100)];
    const { elements, frameId } = wrapInFrame(els, ["a", "b"], "VPC", idFactory);
    expect(frameId).not.toBeNull();
    const frame = elements.find((el) => el.id === frameId)!;
    expect(frame.type).toBe("frame");
    expect((frame as DrawElement & { children: string[] }).children).toEqual(["a", "b"]);
    expect(frame.x).toBe(-28);
    // Inserted below the lowest selected index.
    expect(elements[0].id).toBe(frameId);
  });

  it("moves members with the frame, recursively", () => {
    const inner = {
      ...rect("inner", 50, 50),
      type: "frame",
      children: ["leaf"],
      text: "subnet",
    } as DrawElement;
    const els = [
      { ...rect("outer", 0, 0, 400, 400), type: "frame", children: ["inner", "loose"], text: "vpc" } as DrawElement,
      inner,
      rect("leaf", 60, 60, 40, 40),
      rect("loose", 10, 10, 20, 20),
    ];
    expect(frameDescendants(els, "outer").sort()).toEqual(["inner", "leaf", "loose"]);
    const next = moveWithFrames(els, new Map([["outer", { x: 10, y: 5 }]]));
    const at = (id: string) => {
      const el = next.find((e) => e.id === id)!;
      return [el.x, el.y];
    };
    expect(at("outer")).toEqual([10, 5]);
    expect(at("inner")).toEqual([60, 55]);
    expect(at("leaf")).toEqual([70, 65]);
    expect(at("loose")).toEqual([20, 15]);
  });

  it("shifts arrow geometry when its frame moves", () => {
    const els = [
      { ...rect("f", 0, 0, 400, 400), type: "frame", children: ["arr"], text: "g" } as DrawElement,
      arrow("arr", "c1", { x: 10, y: 10 }, { x: 50, y: 50 }, [{ x: 30, y: 40 }]),
    ];
    const next = moveWithFrames(els, new Map([["f", { x: 5, y: 5 }]]));
    const arr = next.find((e) => e.id === "arr")! as DrawElement & {
      startPoint: { x: number; y: number };
      waypoints: Array<{ x: number; y: number }>;
    };
    expect(arr.startPoint).toEqual({ x: 15, y: 15 });
    expect(arr.waypoints).toEqual([{ x: 35, y: 45 }]);
  });

  it("moves both endpoints of a line with its frame", () => {
    const frame: DrawElement = { ...rect("f", 0, 0), type: "frame", children: ["line"] };
    const line: DrawElement = {
      ...rect("line", 10, 20, 30, 0),
      type: "line",
      startPoint: { x: 10, y: 20 },
      endPoint: { x: 40, y: 20 },
    };
    const next = moveWithFrames([frame, line], new Map([["f", { x: 15, y: -5 }]]));
    expect(next[1]).toMatchObject({
      x: 25,
      y: 15,
      startPoint: { x: 25, y: 15 },
      endPoint: { x: 55, y: 15 },
    });
  });
});

describe("remapImportIds", () => {
  it("freshens ids and rewrites every internal reference", () => {
    n = 500;
    const withConn = { ...rect("a", 0, 0), connectionIds: ["c1"] };
    const els = [
      withConn,
      arrow("arr", "c1", { x: 100, y: 30 }, { x: 300, y: 30 }),
      { ...rect("f", 0, 0, 400, 400), type: "frame", children: ["a", "arr"], text: "g" } as DrawElement,
      { ...rect("x", 0, 0), type: "opaque", sourceType: "future-widget", source: {} } as DrawElement,
    ];
    const conns = [conn("c1", "arr", "a", undefined)];
    const result = remapImportIds(els, conns, idFactory);
    expect(result.imported).toBe(3);
    expect(result.skipped).toBe(1);
    const ids = result.elements.map((el) => el.id);
    expect(ids).not.toContain("a");
    const newArrow = result.elements.find((el) => el.type === "arrow")!;
    const newConn = result.connections.find((c) => c.arrowElementId === newArrow.id)!;
    expect(newArrow.connectionId).toBe(newConn.id);
    const host = result.elements.find((el) => el.text !== "g" && el.type === "rectangle")!;
    expect(newConn.startElementId).toBe(host.id);
    expect(host.connectionIds).toContain(newConn.id);
    const frame = result.elements.find((el) => el.type === "frame")! as DrawElement & { children: string[] };
    expect(frame.children).toHaveLength(2);
    expect(frame.children).toContain(host.id);
  });

  it("drops ends that point outside the import", () => {
    n = 600;
    const els = [arrow("arr", "c1", { x: 0, y: 0 }, { x: 10, y: 10 })];
    const conns = [conn("c1", "arr", "ghost", undefined)];
    const result = remapImportIds(els, conns, idFactory);
    expect(result.connections[0].startElementId).toBeUndefined();
    expect(result.connections[0].startAngle).toBeUndefined();
  });
});

describe("resizeWithAspect", () => {
  const orig: Box = { x: 0, y: 0, width: 100, height: 80 };

  it("scales corners uniformly from the dominant axis", () => {
    // growY (100) dominates growX (20): uniform scale 180/80 = 2.25.
    const next = resizeWithAspect(orig, "se", 20, 100);
    expect(next).toEqual({ x: 0, y: 0, width: 225, height: 180 });
  });

  it("drives the scale from width when it dominates", () => {
    const next = resizeWithAspect(orig, "se", 100, 20);
    // scale 200/100 = 2 -> 200x160.
    expect(next).toEqual({ x: 0, y: 0, width: 200, height: 160 });
  });

  it("anchors west/north resizes at the opposite edge", () => {
    const next = resizeWithAspect(orig, "w", -20, 0);
    expect(next.width).toBe(120);
    expect(next.x).toBe(-20);
    expect(next.height).toBeCloseTo(96, 6);
  });

  it("clamps to a minimum size", () => {
    const next = resizeWithAspect(orig, "se", -1000, -1000);
    expect(next.width).toBe(8);
    expect(next.height).toBe(8);
  });
});



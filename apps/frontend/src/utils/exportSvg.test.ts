import { describe, expect, it } from "vitest";
import { diagramBounds, exportDiagramSvg } from "./exportSvg";
import type { Connection, DrawElement } from "../types";

const style = {
  strokeColor: "#1e1e1e",
  backgroundColor: "transparent",
  strokeWidth: 2,
  fillStyle: "solid",
  opacity: 1,
};

function rect(id: string, x: number, y: number): DrawElement {
  return {
    id, type: "rectangle", x, y, width: 100, height: 60, angle: 0,
    style: { ...style }, isSelected: false, text: "Box",
    connectionIds: ["c1"], version: 0, versionNonce: 0, isDeleted: false,
  } as DrawElement;
}

function iconEl(id: string, x: number, y: number): DrawElement {
  return {
    id, type: "icon", icon: "docker", x, y, width: 104, height: 124, angle: 0,
    style: { ...style, strokeColor: "#2496ED" }, isSelected: false, text: "Docker",
    connectionIds: ["c1"], version: 0, versionNonce: 0, isDeleted: false,
  } as DrawElement;
}

function arrowEl(): DrawElement {
  return {
    id: "arr1", type: "arrow", x: 100, y: 0, width: 100, height: 0, angle: 0,
    style: { ...style }, isSelected: false, text: "deploys",
    startPoint: { x: 100, y: 30 }, endPoint: { x: 250, y: 62 },
    connectionId: "c1", startSide: "right", endSide: "left", direction: "right",
    routing: "orthogonal", lineStyle: "dashed", startArrow: true,
    version: 0, versionNonce: 0, isDeleted: false,
  } as DrawElement;
}

const conns: Connection[] = [
  {
    id: "c1", arrowElementId: "arr1", startElementId: "r1", endElementId: "i1",
    startAngle: 0, endAngle: 3.14159,
    version: 0, versionNonce: 0, isDeleted: false,
  } as Connection,
];

describe("diagramBounds", () => {
  it("unions live elements with padding and handles empties", () => {
    expect(diagramBounds([])).toEqual({ x: 0, y: 0, width: 800, height: 600 });
    const b = diagramBounds([rect("r1", 10, 20), iconEl("i1", 200, 20)], 0);
    expect(b).toEqual({ x: 10, y: 20, width: 294, height: 124 });
  });
});

describe("exportDiagramSvg", () => {
  const els = [rect("r1", 0, 0), iconEl("i1", 250, 0), arrowEl()];

  it("produces a standalone document with shapes, glyphs, and labels", () => {
    const svg = exportDiagramSvg(els, conns);
    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
    expect(svg).toContain("Box");
    expect(svg).toContain("Docker");
    expect(svg).toContain("deploys");
    // Bidirectional markers + dashed path.
    expect(svg).toContain("marker-start");
    expect(svg).toContain("stroke-dasharray");
    // Nested tinted glyph.
    expect(svg).toContain('viewBox="0 0 24 24"');
    expect(svg).toContain("#2496ED");
  });

  it("escapes XML in text and degrades unknown icons to placeholders", () => {
    const bad = [
      { ...rect("r1", 0, 0), text: 'a<b>&"q"' },
      { ...iconEl("i1", 250, 0), icon: "nope", text: "Missing" },
    ] as DrawElement[];
    const svg = exportDiagramSvg(bad, []);
    expect(svg).toContain("a&lt;b&gt;&amp;&quot;q&quot;");
    expect(svg).toContain("Missing");
    expect(svg).toContain("stroke-dasharray");
  });

  it("renders frames with title tabs", () => {
    const frame = {
      id: "f1", type: "frame", children: ["r1"], x: -10, y: -10, width: 200, height: 120, angle: 0,
      style: { ...style }, isSelected: false, text: "VPC",
      connectionIds: [], version: 0, versionNonce: 0, isDeleted: false,
    } as DrawElement;
    const svg = exportDiagramSvg([rect("r1", 0, 0), frame], []);
    expect(svg).toContain("VPC");
    expect(svg).toContain('stroke-dasharray="9 5"');
  });

  it("keeps the root presentation properties of original line glyphs", () => {
    const svg = exportDiagramSvg([{ ...iconEl("client", 0, 0), icon: "client" } as DrawElement], []);
    expect(svg).toContain('fill="none" stroke="#2496ED"');
  });
});

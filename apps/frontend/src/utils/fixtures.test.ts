import { describe, expect, it } from "vitest";
import { exportDiagramSvg } from "./exportSvg";
import { computeArrowPath } from "../hooks/useRender/renderArrow";
import { getTechIcon } from "../icons/techIcons";
import type { Connection, DrawElement } from "../types";

interface FixtureDoc {
  title: string;
  description: string;
  elements: DrawElement[];
  connections: Connection[];
}

// Fixtures ship as JSON artifacts (importable in the app); load them raw so
// the test validates exactly what ships.
const docs = import.meta.glob<string>("../fixtures/*.json", {
  query: "?raw",
  import: "default",
  eager: true,
});

const names = Object.keys(docs).sort();
if (names.length === 0) throw new Error("no fixtures found");

function load(path: string): FixtureDoc {
  return JSON.parse(docs[path]) as FixtureDoc;
}

describe("representative architecture fixtures", () => {
  it("ships the five required diagrams", () => {
    expect(names).toHaveLength(5);
    const titles = names.map((n) => load(n).title);
    expect(titles.join(" | ")).toContain("AWS");
  });

  for (const path of names) {
    describe(path, () => {
      const doc = load(path);

      it("has unique element and connection ids", () => {
        const elIds = doc.elements.map((el) => el.id);
        expect(new Set(elIds).size).toBe(elIds.length);
        const connIds = doc.connections.map((c) => c.id);
        expect(new Set(connIds).size).toBe(connIds.length);
      });

      it("references resolve: arrows, shapes, frames, and icons", () => {
        const elIds = new Set(doc.elements.map((el) => el.id));
        for (const c of doc.connections) {
          expect(elIds.has(c.arrowElementId)).toBe(true);
          if (c.startElementId) expect(elIds.has(c.startElementId)).toBe(true);
          if (c.endElementId) expect(elIds.has(c.endElementId)).toBe(true);
        }
        for (const el of doc.elements) {
          if (el.type === "icon") {
            expect(getTechIcon(el.icon)).toBeDefined();
            expect((el.text ?? "").trim().length).toBeGreaterThan(0);
          }
          if (el.type === "frame") {
            expect(el.children.length).toBeGreaterThan(0);
            for (const child of el.children) expect(elIds.has(child)).toBe(true);
          }
          expect(Number.isFinite(el.x) && Number.isFinite(el.y)).toBe(true);
        }
      });

      it("routes every connector to a sane path", () => {
        const arrows = doc.elements.filter((el) => el.type === "arrow");
        expect(arrows.length).toBeGreaterThan(0);
        for (const arrow of arrows) {
          const pts = computeArrowPath(arrow, doc.connections, doc.elements);
          expect(pts.length).toBeGreaterThanOrEqual(2);
          for (const p of pts) {
            expect(Number.isFinite(p.x) && Number.isFinite(p.y)).toBe(true);
          }
        }
      });

      it("exports to standalone SVG with all icons and labels", () => {
        const svg = exportDiagramSvg(doc.elements, doc.connections);
        expect(svg.startsWith("<svg")).toBe(true);
        expect(svg).toContain("</svg>");
        for (const el of doc.elements) {
          if (el.type === "icon") {
            expect(svg).toContain(`>${(el.text ?? "").trim()}<`);
          }
          if (el.type === "arrow" && (el.text ?? "").trim()) {
            expect(svg).toContain((el.text ?? "").trim());
          }
        }
        const nestedIcons = (svg.match(/viewBox="0 0 24 24"/g) ?? []).length;
        const iconCount = doc.elements.filter((el) => el.type === "icon").length;
        expect(nestedIcons).toBe(iconCount);
      });
    });
  }
});

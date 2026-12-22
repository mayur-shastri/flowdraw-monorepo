import { describe, expect, it } from "vitest";
import { readDiagramArrays } from "./diagramLoading";
import { remapImportIds } from "./diagramOps";

describe("existing diagram compatibility", () => {
  it("loads pre-version shapes, date revisions, custom metadata, and point fallbacks", () => {
    const version = "2024-05-01T09:00:00.000Z";
    const diagram = readDiagramArrays([
      { id: "legacy", type: "rectangle", version, metadata: { owner: "orders" } },
      { id: "arrow", type: "arrow", x: 10, y: 20, width: 25, height: 10 },
      { id: "deleted", type: "ellipse", isDeleted: true },
    ], null);
    expect(diagram.elements[0]).toMatchObject({ id: "legacy", version: Date.parse(version), metadata: { owner: "orders" } });
    expect(diagram.elements[1]).toMatchObject({ startPoint: { x: 10, y: 20 }, endPoint: { x: 35, y: 30 } });
    expect(diagram.elements[2].isDeleted).toBe(true);
    expect(diagram.connections).toEqual([]);
  });

  it("remaps imported frames and both sides of an attached connector", () => {
    const doc = readDiagramArrays([
      { id: "frame", type: "frame", children: ["service", "db"] },
      { id: "service", type: "rectangle", text: "Orders", connectionIds: ["edge"] },
      { id: "db", type: "icon", icon: "postgresql", connectionIds: ["edge"] },
      { id: "arrow", type: "arrow", connectionId: "edge" },
    ], [{ id: "edge", arrowElementId: "arrow", startElementId: "service", endElementId: "db" }]);
    let next = 0;
    const copy = remapImportIds(doc.elements, doc.connections, () => "copy-" + ++next);
    expect(copy.elements[0]).toMatchObject({ type: "frame", children: ["copy-2", "copy-3"] });
    expect(copy.elements[2]).toMatchObject({ icon: "postgresql", connectionIds: ["copy-5"] });
    expect(copy.elements[3]).toMatchObject({ connectionId: "copy-5" });
    expect(copy.connections[0]).toMatchObject({ arrowElementId: "copy-4", startElementId: "copy-2", endElementId: "copy-3" });
  });
});

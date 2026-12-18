import { describe, expect, it } from "vitest";
import { buildContextRefs, mergeContextRefs } from "./contextRefs";
import type { Connection, DrawElement, ElementStyle } from "../types";

const style = {
  strokeColor: "#000",
  backgroundColor: "#fff",
  strokeWidth: 2,
  fillStyle: "solid",
  opacity: 1,
} as ElementStyle;

function node(id: string, extra: Partial<DrawElement> = {}): DrawElement {
  return {
    id,
    type: "rectangle",
    x: 0,
    y: 0,
    width: 10,
    height: 10,
    angle: 0,
    style,
    isSelected: false,
    connectionIds: [],
    version: new Date(0),
    isDeleted: false,
    versionNonce: 1,
    ...extra,
  } as DrawElement;
}

describe("context refs", () => {
  it("builds node refs with readable labels", () => {
    const elements = [node("a", { text: "Orders API" }), node("b", { type: "icon", icon: "postgres" } as Partial<DrawElement>)];
    const refs = buildContextRefs(elements, [], ["a", "b"]);
    expect(refs).toHaveLength(2);
    expect(refs[0]).toMatchObject({ entityId: "a", kind: "node", label: "Orders API" });
    expect(refs[1]).toMatchObject({ entityId: "b", kind: "node", label: "postgres" });
  });

  it("marks frames and connectors with their kind", () => {
    const elements = [node("f", { type: "frame", children: [] } as Partial<DrawElement>)];
    const connections = [{ id: "c1", isDeleted: false }] as Connection[];
    const refs = buildContextRefs(elements, connections, ["f", "c1"]);
    expect(refs).toMatchObject([
      { entityId: "f", kind: "frame" },
      { entityId: "c1", kind: "connector" },
    ]);
  });

  it("skips deleted and unknown ids", () => {
    const elements = [node("gone", { isDeleted: true })];
    expect(buildContextRefs(elements, [], ["gone", "missing"])).toEqual([]);
  });

  it("merges without duplicating entity ids", () => {
    const current = buildContextRefs([node("a")], [], ["a"]);
    const merged = mergeContextRefs(current, [...current, ...buildContextRefs([node("b")], [], ["b"])]);
    expect(merged.map((r) => r.entityId)).toEqual(["a", "b"]);
  });
});

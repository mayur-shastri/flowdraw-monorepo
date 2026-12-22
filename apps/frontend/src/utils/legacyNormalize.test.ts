import { describe, expect, it } from "vitest";
import { normalizeConnection, normalizeElement } from "./legacyNormalize";

describe("legacy normalization", () => {
  it("fills defaults for pre-enrichment elements", () => {
    const legacy = { id: "old", type: "rectangle", x: 1, y: 2, width: 10, height: 10 };
    const el = normalizeElement(legacy);
    expect(el).not.toBeNull();
    expect(el!.style.strokeColor).toBeTruthy();
    expect(el!.version).toBe(0);
    expect(el!.isDeleted).toBe(false);
    expect(el!.connectionIds).toEqual([]);
    expect(el!.x).toBe(1);
  });

  it("drops entries without an id or type", () => {
    expect(normalizeElement(null)).toBeNull();
    expect(normalizeElement({ type: "rectangle" })).toBeNull();
    expect(normalizeElement("nope")).toBeNull();
  });

  it("normalizes connections the same way", () => {
    const conn = normalizeConnection({ id: "c1", arrowElementId: "a1" });
    expect(conn).not.toBeNull();
    expect(conn!.version).toBe(0);
    expect(conn!.isDeleted).toBe(false);
    expect(normalizeConnection(null)).toBeNull();
  });

  it("loads legacy arrays with mixed malformed records", () => {
    const legacy = [{ id: "old", type: "rectangle", x: 1, y: 2, width: 10, height: 10 }, null];
    const elements = legacy.map(normalizeElement).filter(Boolean);
    expect(elements).toHaveLength(1);
    expect(elements[0]?.id).toBe("old");
    expect(elements[0]?.style).toBeTruthy();
  });
});

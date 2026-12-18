import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { normalizeConnection, normalizeElement } from "./legacyNormalize";
import { mergeElements } from "../webrtc/mergeElements";

const store = new Map<string, string>();

beforeEach(() => {
  store.clear();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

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

  it("merges legacy payloads without throwing", () => {
    const legacy = [
      { id: "old", type: "rectangle", x: 1, y: 2, width: 10, height: 10 },
      null,
    ] as unknown as Parameters<typeof mergeElements>[1];
    const merged = mergeElements([], legacy, "d1");
    expect(merged).toHaveLength(1);
    expect(merged[0].id).toBe("old");
    expect(merged[0].style).toBeTruthy();
  });
});

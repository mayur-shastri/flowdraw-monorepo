import { describe, expect, it } from "vitest";
import {
  ASSISTANT_DEFAULT_WIDTH,
  ASSISTANT_MAX_WIDTH,
  ASSISTANT_MIN_WIDTH,
  DEFAULT_LAYOUT,
  clampAssistantWidth,
  loadLayout,
  resetLayout,
  saveLayout,
} from "./layout";

function memoryStorage(initial?: Record<string, string>) {
  const store = new Map(Object.entries(initial ?? {}));
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
  };
}

describe("editor layout prefs", () => {
  it("clamps the assistant width to the supported range", () => {
    expect(clampAssistantWidth(10)).toBe(ASSISTANT_MIN_WIDTH);
    expect(clampAssistantWidth(10000)).toBe(ASSISTANT_MAX_WIDTH);
    expect(clampAssistantWidth(Number.NaN)).toBe(ASSISTANT_DEFAULT_WIDTH);
    expect(clampAssistantWidth(420)).toBe(420);
  });

  it("round-trips prefs through storage", () => {
    const storage = memoryStorage();
    saveLayout({ ...DEFAULT_LAYOUT, theme: "dark", assistantWidth: 400 }, storage);
    const loaded = loadLayout(storage);
    expect(loaded.theme).toBe("dark");
    expect(loaded.assistantWidth).toBe(400);
    expect(loaded.assistantOpen).toBe(DEFAULT_LAYOUT.assistantOpen);
  });

  it("falls back to defaults on corrupt or missing data", () => {
    expect(loadLayout(memoryStorage())).toEqual(DEFAULT_LAYOUT);
    expect(loadLayout(memoryStorage({ "flowdraw.editor.layout.v1": "nope{" }))).toEqual(
      DEFAULT_LAYOUT
    );
  });

  it("resets to defaults and clears storage", () => {
    const storage = memoryStorage();
    saveLayout({ ...DEFAULT_LAYOUT, theme: "dark" }, storage);
    expect(resetLayout(storage)).toEqual(DEFAULT_LAYOUT);
    expect(loadLayout(storage)).toEqual(DEFAULT_LAYOUT);
  });
});

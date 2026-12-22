import { afterEach, expect, it, vi } from "vitest";
import { diagramRequestTimeout, readDiagramArrays, withLoadTimeout } from "./diagramLoading";
import { getItemLocalStorage } from "./localStorage";

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

it("finishes a stalled session check with a timeout", async () => {
    vi.useFakeTimers();
    const rejection = expect(withLoadTimeout(new Promise(() => {}))).rejects.toThrow("Loading timed out");
    await vi.advanceTimersByTimeAsync(diagramRequestTimeout);
    await rejection;
});

it("accepts legacy null collections and repairs malformed drawing geometry", () => {
    expect(readDiagramArrays(null, null)).toEqual({ elements: [], connections: [], diagnostics: [] });
    const result = readDiagramArrays([
        { id: "stroke", type: "freedraw", points: [null, { x: 3, y: 4 }, { x: "bad", y: 0 }] },
        { id: "line", type: "line", x: 10, y: 20, width: 30, height: 40, startPoint: null },
    ], null);
    expect(result.elements[0]).toMatchObject({ points: [{ x: 3, y: 4 }] });
    expect(result.elements[1]).toMatchObject({ startPoint: { x: 10, y: 20 }, endPoint: { x: 40, y: 60 } });
    expect(() => readDiagramArrays({ malformed: true }, [])).toThrow("Unexpected diagram payload");
});

it("ignores corrupted browser storage during diagram reload", () => {
    vi.stubGlobal("localStorage", { getItem: () => "{invalid" });
    expect(getItemLocalStorage("currentDiagramId")).toBeNull();
});

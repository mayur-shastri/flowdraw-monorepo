import { expect, it, vi } from "vitest";
import { normalizeElement } from "../../utils/legacyNormalize";
import { renderFreedraw } from "./renderFreeDraw";

it("skips a cached freehand stroke saved before point lists were normalized", () => {
  const stroke = normalizeElement({ id: "legacy-stroke", type: "freedraw", points: null });
  if (stroke?.type !== "freedraw") throw new Error("Expected a freehand element");

  const beginPath = vi.fn();
  const canvas = { beginPath, moveTo: vi.fn(), lineTo: vi.fn(), stroke: vi.fn() };
  renderFreedraw(canvas, stroke);
  expect(beginPath).not.toHaveBeenCalled();
});

import { describe, expect, it } from "vitest";
import { normalizeElement } from "../../utils/legacyNormalize";
import { fitDiagramPreview } from "./previewFit";

describe("dashboard preview fit", () => {
  it("fits visible artwork without including deleted geometry", () => {
    const visible = normalizeElement({ id: "visible", type: "icon", x: 0, y: 0, width: 100, height: 100 })!;
    const deleted = normalizeElement({ id: "deleted", type: "rectangle", x: 10000, y: 10000, width: 200, height: 200, isDeleted: true })!;
    expect(fitDiagramPreview([visible, deleted], [], 240, 116)).toEqual(fitDiagramPreview([visible], [], 240, 116));
    expect(fitDiagramPreview([deleted], [], 240, 116)).toBeNull();
  });

  it("fits a zero-height line from the actual endpoints", () => {
    const line = normalizeElement({ id: "line", type: "line", width: 0, height: 0,
      startPoint: { x: -300, y: 20 }, endPoint: { x: 300, y: 20 } })!;
    const fit = fitDiagramPreview([line], [], 240, 116)!;
    expect(fit.x - 300 * fit.scale).toBeCloseTo(12);
    expect(fit.x + 300 * fit.scale).toBeCloseTo(228);
    expect(fit.y + 20 * fit.scale).toBeCloseTo(58);
  });
});

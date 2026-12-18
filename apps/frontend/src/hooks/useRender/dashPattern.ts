import type { ArrowElement } from "../../types";

/** Dash pattern for a line style, scaled mildly with stroke width. */
export function dashPattern(
  lineStyle: ArrowElement["lineStyle"],
  strokeWidth: number
): number[] {
  const w = Math.max(1, strokeWidth || 1);
  if (lineStyle === "dashed") return [7 * w, 4.5 * w];
  if (lineStyle === "dotted") return [1.5 * w, 3.5 * w];
  return [];
}

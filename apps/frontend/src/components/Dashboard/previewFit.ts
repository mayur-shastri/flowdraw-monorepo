import type { Connection, DrawElement, Point } from "../../types";
import { computeArrowPath } from "../../hooks/useRender/renderArrow";
import { getRotatedCorners } from "../../utils/geometry";

export function fitDiagramPreview(elements: DrawElement[], connections: Connection[], width: number, height: number) {
  const live = elements.filter(element => !element.isDeleted);
  let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
  function include(point: Point) {
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) return;
    left = Math.min(left, point.x);
    right = Math.max(right, point.x);
    top = Math.min(top, point.y);
    bottom = Math.max(bottom, point.y);
  }
  for (const element of live) {
    if (element.type === "arrow") {
      computeArrowPath(element, connections, live).forEach(include);
    } else if (element.type === "line") {
      include(element.startPoint);
      include(element.endPoint);
    } else if (element.type === "freedraw") {
      element.points.forEach(include);
    } else {
      getRotatedCorners(element).forEach(include);
    }
  }
  if (!Number.isFinite(left)) return null;
  const padding = Math.min(12, width / 8, height / 8);
  const scale = Math.min(2, (width - 2 * padding) / Math.max(1, right - left), (height - 2 * padding) / Math.max(1, bottom - top));
  return {
    x: width / 2 - ((left + right) / 2) * scale,
    y: height / 2 - ((top + bottom) / 2) * scale,
    scale,
  };
}

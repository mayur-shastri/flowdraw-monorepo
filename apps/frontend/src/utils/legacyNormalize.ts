import { defaultStyle } from "../constants";
import type { Connection, DrawElement, Point } from "../types";

const finite = (value: unknown): number => typeof value === "number" && Number.isFinite(value) ? value : 0;

function isPoint(value: unknown): value is Point {
  if (!value || typeof value !== "object") return false;
  const point = value as Partial<Point>;
  return Number.isFinite(point.x) && Number.isFinite(point.y);
}

function asNumber(value: unknown, fallback: number): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  // Legacy rows serialized Date objects; compare chronologically.
  if (typeof value === "string" && value) {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

/**
 * Old diagrams predate the versioning/collab enrichment: elements may lack
 * `style`, `version`, `versionNonce`, `connectionIds`, or even `isDeleted`,
 * and DB columns may be NULL. Normalizing at the merge boundary keeps one
 * legacy shape from crashing the render loop or the merge itself.
 * Returns null for entries that are not salvageable (missing id/type).
 */
export function normalizeElement(raw: unknown): DrawElement | null {
  if (!raw || typeof raw !== "object") return null;
  const el = raw as Record<string, unknown>;
  if (typeof el.id !== "string" || typeof el.type !== "string") return null;
  const x = finite(el.x);
  const y = finite(el.y);
  const width = finite(el.width);
  const height = finite(el.height);
  const geometry = el.type === "line" || el.type === "arrow"
    ? {
        startPoint: isPoint(el.startPoint) ? el.startPoint : { x, y },
        endPoint: isPoint(el.endPoint) ? el.endPoint : { x: x + width, y: y + height },
      }
    : el.type === "freedraw"
      ? { points: Array.isArray(el.points) ? el.points.filter(isPoint) : [] }
      : {};
  return {
    ...(el as object),
    ...geometry,
    x, y, width, height,
    angle: finite(el.angle),
    text: typeof el.text === "string" ? el.text : undefined,
    style: { ...defaultStyle, ...((el.style as object) ?? {}) },
    version: asNumber(el.version, 0),
    versionNonce: asNumber(el.versionNonce, 0),
    isDeleted: el.isDeleted === true,
    isSelected: false,
    connectionIds: Array.isArray(el.connectionIds)
      ? (el.connectionIds as string[]).filter((id) => typeof id === "string")
      : [],
  } as unknown as DrawElement;
}

export function normalizeConnection(raw: unknown): Connection | null {
  if (!raw || typeof raw !== "object") return null;
  const conn = raw as Record<string, unknown>;
  if (typeof conn.id !== "string") return null;
  return {
    ...(conn as object),
    version: asNumber(conn.version, 0),
    versionNonce: asNumber(conn.versionNonce, 0),
    isDeleted: conn.isDeleted === true,
  } as unknown as Connection;
}

/**
 * Shared diagram wire contract. The backend stores `elements`/`connections`
 * opaquely (Prisma Json), so this package defines the shapes both sides
 * agree on without forcing either side's richer internal model to change.
 */

export type ElementKind =
  | "selection"
  | "freedraw"
  | "rectangle"
  | "ellipse"
  | "arrow"
  | "line"
  | "diamond"
  | "rhombus"
  | "eraser"
  | "text"
  | "selection-outline"
  | "icon"
  | "frame";

export interface DiagramElementWire {
  id: string;
  type: ElementKind | string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  angle?: number;
  text?: string;
  style?: Record<string, string | number | boolean | undefined>;
  version?: number | string;
  versionNonce?: number;
  isDeleted?: boolean;
  isSelected?: boolean;
  connectionIds?: string[];
  [key: string]: unknown;
}

export interface DiagramConnectionWire {
  id: string;
  arrowElementId: string;
  startElementId?: string;
  endElementId?: string;
  startAngle?: number;
  endAngle?: number;
  version?: number | string;
  versionNonce?: number;
  isDeleted?: boolean;
  [key: string]: unknown;
}

/** What the API accepts/stores per diagram. */
export interface DiagramPayload {
  title: string;
  elements: DiagramElementWire[];
  connections: DiagramConnectionWire[];
}

/** Runtime guard for inbound payloads (backend + MCP). */
export function isDiagramPayload(value: unknown): value is DiagramPayload {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.title === "string" &&
    Array.isArray(v.elements) &&
    Array.isArray(v.connections)
  );
}

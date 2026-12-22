export type Point = {
  x: number;
  y: number;
};

export type ElementType = 'freedraw' | 'rectangle' | 'ellipse' | 'arrow' | 'line' | 'diamond' | 'rhombus' | 'text' | 'opaque' | 'icon' | 'frame';

export type ElementStyle = {
  strokeColor: string;
  backgroundColor: string;
  strokeWidth: number;
  fillStyle: 'solid' | 'hachure';
  opacity: number;
  fontSize?: number;
  fontFamily?: string;
  textAlign?: 'left' | 'center' | 'right';
  text?: string;
  cornerRadius?: number;
};

export type ElementBase = {
  id: string;
  type: ElementType;
  x: number;
  y: number;
  width: number;
  height: number;
  angle: number;
  style: ElementStyle;
  /** Legacy UI and WebRTC compatibility fields. */
  isSelected: boolean;
  componentId?: string;
  properties?: Record<string, Json>;
  semantic?: EntitySemantics;
  text?: string;
  isMarkedForDeletion?: boolean;
  connectionIds: string[];
  version: number;
  isDeleted: boolean;
  versionNonce: number;
};

export type FreedrawElement = ElementBase & {
  type: 'freedraw';
  points: Point[];
};

export type RectangleElement = ElementBase & {
  type: 'rectangle';
};

export type EllipseElement = ElementBase & {
  type: 'ellipse';
};

export type ArrowElement = ElementBase & {
  type: 'arrow';
  startPoint: Point;
  endPoint: Point;
  connectionId: string;
  startSide: 'top' | 'bottom' | 'left' | 'right' | null;
  endSide: 'top' | 'bottom' | 'left' | 'right' | null;
  direction: 'up' | 'right' | 'down' | 'left';
  /** Pinned intermediate routing points (absolute canvas coords). User
   *  intent: preserved across node moves, spliced into the routed path. */
  waypoints?: Point[];
  /** Routing style; defaults to 'orthogonal' when absent. */
  routing?: 'orthogonal' | 'straight' | 'curved';
  /** Draw an arrowhead at the start too (bidirectional relationship). */
  startArrow?: boolean;
  /** Line pattern; defaults to 'solid' when absent. */
  lineStyle?: 'solid' | 'dashed' | 'dotted';
};

export type LineElement = ElementBase & {
  type: 'line';
  startPoint: Point;
  endPoint: Point;
  /** Line pattern; defaults to 'solid' when absent. */
  lineStyle?: 'solid' | 'dashed' | 'dotted';
};

export type DiamondElement = ElementBase & {
  type: 'diamond';
};

export type RhombusElement = ElementBase & {
  type: 'rhombus';
};

export type TextElement = ElementBase & {
  type: 'text';
  text: string;
};

/**
 * A technology component from the library (Phase 2). `icon` is the stable
 * registry id (src/icons/techIcons.ts); the human-readable caption lives in
 * `text` like every other element. Optional `meta` carries future
 * machine-readable annotations without touching the render path.
 */
export type IconElement = ElementBase & {
  type: 'icon';
  icon: string;
  meta?: Record<string, string | number | boolean>;
};

/**
 * A visual boundary container (VPC, subnet, availability zone, service
 * group...). The title lives in `text`; `children` holds member element ids.
 * Members move with the frame; deleting a frame keeps its members.
 */
export type FrameElement = ElementBase & {
  type: 'frame';
  children: string[];
};

export type OpaqueElement = ElementBase & {
  type: 'opaque';
  sourceType: string;
  source: JsonObject;
};

export type DrawElement =
  | FreedrawElement
  | RectangleElement
  | EllipseElement
  | ArrowElement
  | LineElement
  | DiamondElement
  | RhombusElement
  | TextElement
  | IconElement
  | FrameElement
  | OpaqueElement;

export type Connection = {
  id: string;
  semantic?: RelationshipSemantics;
  startElementId?: string;
  endElementId?: string;
  startAngle?: number; // Angle from start element's center
  endAngle?: number;   // Angle from end element's center
  arrowElementId: string; // Optional reference to visual arrow
  version: number;
  isDeleted: boolean;
  versionNonce: number; // a random number between 0 and 1
};

export type DropdownButtonProps = {
  content: string;
  handleClick: () => void;
  color: string;
  icon: 'user' | 'settings' | 'logout' | 'layers' | 'star' | 'clock' | 'share-2' | 'invitations';
};


export type Json = null | boolean | number | string | Json[] | JsonObject;
export type JsonObject = { [key: string]: Json };
export interface EntitySemantics {
  responsibility?: string;
  metadata?: JsonObject;
}
export interface RelationshipSemantics {
  kind?: string;
  direction?: "forward" | "bidirectional" | "undirected";
  metadata?: JsonObject;
}
export interface DiagramDocument {
  schemaVersion: 1;
  title: string;
  elements: readonly DrawElement[];
  connections: readonly Connection[];
}
export const defaultStyle: ElementStyle = {
  strokeColor: "#1e1e1e",
  backgroundColor: "rgba(255, 255, 255, 0.4)",
  strokeWidth: 2,
  fillStyle: "hachure",
  opacity: 1,
};

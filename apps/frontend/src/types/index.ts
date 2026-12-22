import type { ApplyResult, DiagramOperation, GesturePreviewOperation } from "@flowdraw/core/diagram";
import type { Point, ElementType as DomainType, DrawElement as DomainElement } from "@flowdraw/core/diagram";
import type { ElementBase, TextElement, Connection } from "@flowdraw/core/diagram";
export type { Point, ElementStyle, ElementBase, FreedrawElement, RectangleElement, EllipseElement, ArrowElement, LineElement, DiamondElement, RhombusElement, TextElement, IconElement, FrameElement, OpaqueElement, Connection } from "@flowdraw/core/diagram";
export type ElementType = DomainType | 'selection' | 'eraser' | 'selection-outline';
export type SelectionOutline = Omit<ElementBase, 'type'> & { type: 'selection-outline' };
export type DrawElement = DomainElement;

export type ToolOption = {
  type: ElementType;
  icon: string;
  label: string;
};

export type ResizeHandle = 'top-left' | 'top' | 'top-right' | 'left' | 'right' | 'bottom-left' | 'bottom' | 'bottom-right';

export interface CanvasProps {
  elements: DrawElement[];
  applyOperations: (operations: DiagramOperation[], onAccepted?: (result: Extract<ApplyResult, { ok: true }>) => void) => boolean;
  beginGesture: () => void;
  endGesture: () => void;
  showGesture: (operation: GesturePreviewOperation) => void;
  showErasure: (ids: ReadonlySet<string>) => void;
  tool: ElementType;
  setActiveTool: (tool: ElementType) => void;
  selectedElementIds: string[];
  setSelectedElementIds: React.Dispatch<React.SetStateAction<string[]>>;
  scale: number;
  setScale: React.Dispatch<React.SetStateAction<number>>;
  panOffset: Point;
  setPanOffset: React.Dispatch<React.SetStateAction<Point>>;
  onElementComplete: () => void;
  onTextEdit: (element: TextElement) => void;
  hoveredElement: DrawElement | null;
  setHoveredElement: (element: DrawElement | null) => void;
  arrowStartPoint: ArrowPoint | null;
  setArrowStartPoint: (point: ArrowPoint | null) => void;
  arrowEndPoint: ArrowPoint | null;
  setArrowEndPoint: (point: ArrowPoint | null) => void;
  connections: Connection[];
  selectionBox: {
    startX: number;
    startY: number;
    width: number;
    height: number;
    isActive: boolean;
  } | null;
  setSelectionBox: React.Dispatch<React.SetStateAction<{
    startX: number;
    startY: number;
    width: number;
    height: number;
    isActive: boolean;
  } | null>>;
  peerConnectionsRef : React.RefObject<Record<string, RTCPeerConnection>>;
  dataChannelsRef: React.RefObject<Record<string, RTCDataChannel>>;
  peerIdRef : React.RefObject<string | null>;
  lastMousePos : Point;
  peerNameRef : React.RefObject<string | null>;
  peerColorRef : React.RefObject<string | null>;
}

export type ResizeDirection = 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'nw' | 'start' | 'end' | null;

export interface TranslatingStartState extends Point {
  startPoint?: Point;
  endPoint?: Point;
  points?: Point[];
}

export interface ArrowPoint {
  elementId?: string;
  point: Point;
}

export interface Invitation {
  id: string;
  type: 'collaboration' | 'team' | 'workspace';
  inviter: {
    name: string;
    email: string;
    avatar?: string;
  };
  diagram: {
    id: string,
    title: string
  }
  invitedAt: string;
  expiresAt?: string;
  status: 'PENDING' | 'ACCEPTED' | 'REJECTED' | 'EXPIRED';
}

export interface InvitationsProps {
  onGoBack?: () => void;
}

export type InvitationCount = {
  countPending: number;
  countAccepted: number;
  countRejected: number;
  countAll: number;
};

export interface CanvasPreviewProps {
  elements: DrawElement[];
  connections: Connection[];
  scale?: number;
  panOffset?: { x: number; y: number };
}

export interface PeerState {
  peerId: string;
  peerName: string;
  peerColor : string;
  cursorPosition: Point;
  currentElement: DrawElement | null;
  selectedElementIds: string[];
  isDrawing: boolean;
  version : Date;
}
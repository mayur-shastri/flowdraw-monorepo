import { deleteSelectionOperations, MAX_STROKE_POINTS, type GesturePreviewOperation, type OperationEndpoint } from "@flowdraw/core/diagram";
import React, { useRef, useState, useEffect, useLayoutEffect } from 'react';
import { ArrowElement, DrawElement, ElementType, LineElement, Point, ResizeDirection, TextElement } from '../../types';
import { calculateClosestBoundaryPoint, generateId } from '../../utils/helpers';
import { useDrawOnCanvas } from '../../hooks/useDrawOnCanvas';
import { useCursorUtils } from '../../hooks/useCursorUtils';
import { useCanvasContext } from '../../contexts/CanvasContext/CanvasContext';
import { defaultStyle } from '../../constants';
import { Connection } from '../../types';
import { useWebRTC } from '../../hooks/useWebRTC';
import { renderPeerStates } from '../../hooks/useRender/renderPeerStates';
import PeerCursor from '../DrawingApp/PeerCursor/PeerCursor';
import { drawCurrentElement } from '../../utils/drawCurrentElement';
import { getTechIcon } from '../../icons/techIcons';
import { subscribeIconLoads } from '../../icons/iconImageCache';
import { ICON_DRAG_MIME } from '../ComponentLibrary';
import { findConnectionHandleAt, shouldCommitArrow } from '../../utils/connectionHandles';
import {
  findArrowEndpointHandleAt,
  findWaypointHandleAt,
  waypointInsertSlot,
  type ArrowEnd,
} from '../../utils/connectionEdit';
import { getConnectedArrowEndPoints, getRotatedCorners } from '../../utils/geometry';
import { computeArrowPath } from '../../hooks/useRender/renderArrow';
import { nearestPathSegment } from '../../utils/connectionEdit';
import { bboxUnion } from "../../utils/diagramOps";
import ContextMenu, { MENU_DIVIDER, type ContextMenuItem } from '../ContextMenu';

type CanvasProps = {
  canEdit: boolean;
  isPanning: boolean;
  peerCanEditRef: React.MutableRefObject<Record<string, boolean>>;
  channelVersion: number;
  committed: { elements: DrawElement[]; connections: Connection[] };
  setPeerElements: React.Dispatch<React.SetStateAction<DrawElement[]>>;
  setPeerConnections: React.Dispatch<React.SetStateAction<Connection[]>>;
};

const Canvas: React.FC<CanvasProps> = ({ canEdit, isPanning, peerCanEditRef, channelVersion, committed, setPeerElements, setPeerConnections }) => {

  const {
    elements,
    applyOperations,
    beginGesture,
    endGesture,
    showGesture,
    showErasure,
    tool,
    setActiveTool,
    selectedElementIds,
    setSelectedElementIds,
    scale,
    setScale,
    panOffset,
    setPanOffset,
    onTextEdit,
    selectionBox,
    setSelectionBox,
    onElementComplete,
    hoveredElement,
    setHoveredElement,
    arrowStartPoint,
    setArrowStartPoint,
    arrowEndPoint,
    setArrowEndPoint,
    connections
  } = useCanvasContext();

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [isDrawing, setIsDrawing] = useState(false);
  const [isResizing, setIsResizing] = useState(false);
  const [isTranslating, setIsTranslating] = useState(false);
  const [rotationPivot, setRotationPivot] = useState<Point | null>(null);
  const gestureIds = useRef<string[]>([]);
  const erased = useRef(new Set<string>());
  const [startPoint, setStartPoint] = useState<Point>({ x: 0, y: 0 });
  const [currentElement, setCurrentElement] = useState<DrawElement | null>(null);
  const [resizeDirection, setResizeDirection] = useState<ResizeDirection>(null);
  // Slice 4: endpoint / waypoint reassignment drags on the selected arrow.
  const [endpointDrag, setEndpointDrag] = useState<{ arrowId: string; connectionId: string; which: ArrowEnd } | null>(null);
  const [waypointDrag, setWaypointDrag] = useState<{
    arrowId: string;
    index: number;
    waypoints: Point[];
    /** Elbow-preserving segment drag: project onto the segment normal. */
    pin?: { anchor: Point; nx: number; ny: number };
  } | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; items: ContextMenuItem[] } | null>(null);

  const { redrawCanvas } = useDrawOnCanvas(canvasRef, isDrawing, currentElement);
  const { updateCursor, checkResizeHandle, checkRotateHandle, findElementAtPosition } = useCursorUtils(canvasRef);

  const { peerStates, setMyState } = useWebRTC({ currentElement, committed, isDrawing, canEdit, peerCanEditRef, channelVersion, setPeerElements, setPeerConnections });

  const handleContextMenu = (event: React.MouseEvent<HTMLCanvasElement>) => {
    event.preventDefault();
    const point = getCoordinates(event);
    const clicked = findElementAtPosition(point);
    let ids = selectedElementIds;
    if (clicked && !clicked.isDeleted && !selectedElementIds.includes(clicked.id)) {
      ids = [clicked.id];
      setSelectedElementIds(ids);
    }
    const live = elements.filter(el => ids.includes(el.id) && !el.isDeleted);
    const single = live.length === 1 ? live[0] : null;
    const items: ContextMenuItem[] = [];

    if (single && single.type === 'arrow') {
      const arrow = single as ArrowElement;
      const setArrow = (presentation: Partial<Pick<ArrowElement, "routing" | "lineStyle" | "startArrow">>) =>
        applyOperations([{ kind: "connector.presentation", id: arrow.id, presentation }]);
      const routing = arrow.routing ?? 'orthogonal';
      items.push(
        { label: `Routing: Elbow${routing === 'orthogonal' ? ' ✓' : ''}`, action: () => setArrow({ routing: 'orthogonal' }) },
        { label: `Routing: Straight${routing === 'straight' ? ' ✓' : ''}`, action: () => setArrow({ routing: 'straight' }) },
        { label: `Routing: Curved${routing === 'curved' ? ' ✓' : ''}`, action: () => setArrow({ routing: 'curved' }) },
        MENU_DIVIDER,
      );
      const lineStyle = arrow.lineStyle ?? 'solid';
      items.push(
        { label: `Line: Solid${lineStyle === 'solid' ? ' ✓' : ''}`, action: () => setArrow({ lineStyle: 'solid' }) },
        { label: `Line: Dashed${lineStyle === 'dashed' ? ' ✓' : ''}`, action: () => setArrow({ lineStyle: 'dashed' }) },
        { label: `Line: Dotted${lineStyle === 'dotted' ? ' ✓' : ''}`, action: () => setArrow({ lineStyle: 'dotted' }) },
        {
          label: `${arrow.startArrow ? 'Remove' : 'Add'} start arrowhead`,
          action: () => setArrow({ startArrow: !arrow.startArrow }),
        },
        MENU_DIVIDER,
      );
    }

    if (live.length >= 2) {
      (['left', 'center-x', 'right', 'top', 'center-y', 'bottom'] as const).forEach(mode => {
        items.push({
          label: `Align ${mode}`,
          action: () => applyOperations([{ kind: "elements.align", ids, mode }]),
        });
      });
      items.push({
        label: 'Distribute horizontally',
        disabled: live.length < 3,
        action: () => applyOperations([{ kind: "elements.distribute", ids, mode: "horizontal" }]),
      });
      items.push({
        label: 'Distribute vertically',
        disabled: live.length < 3,
        action: () => applyOperations([{ kind: "elements.distribute", ids, mode: "vertical" }]),
      });
      items.push({
        label: 'Wrap in container…',
        action: () => {
          const frameId = generateId();
          if (applyOperations([{ kind: "frame.group", id: frameId, name: "Container", memberIds: ids }])) {
            setSelectedElementIds([frameId]);
          }
        },
      });
      items.push(MENU_DIVIDER);
    }

    items.push({
      label: 'Bring forward',
      action: () => applyOperations([{ kind: "elements.order", ids, direction: "forward" }]),
    });
    items.push({
      label: 'Send backward',
      action: () => applyOperations([{ kind: "elements.order", ids, direction: "backward" }]),
    });
    items.push({
      label: 'Duplicate',
      hint: 'Ctrl+D',
      action: () => {
        const previous = new Set(committed.elements.map(el => el.id));
        applyOperations([{ kind: "elements.duplicate", ids, idPrefix: generateId() }], result => {
          setSelectedElementIds(result.changes.elementIds.filter(id => !previous.has(id)));
        });
      },
    });
    items.push({
      label: 'Delete',
      hint: 'Del',
      danger: true,
      action: () => {
        if (!applyOperations(deleteSelectionOperations({ elements, connections }, ids))) return;
        setSelectedElementIds([]);
      },
    });

    setMenu({ x: event.clientX, y: event.clientY, items });
  };

  const handleDoubleClick = (event: React.MouseEvent<HTMLCanvasElement>) => {
    const point = getCoordinates(event);
    const clickedElement = findElementAtPosition(point);

    if (clickedElement && !clickedElement.isDeleted) {
      // Arrows: double-click edits pinned waypoints (add on the path, remove
      // on an existing waypoint) instead of opening the text editor.
      if (clickedElement.type === 'arrow') {
        const arrow = clickedElement as ArrowElement;
        setSelectedElementIds([arrow.id]);
        const radius = 10 / scale;
        const conn = connections.find(c => c.id === arrow.connectionId);
        const resolved = getConnectedArrowEndPoints(
          elements, arrow, conn?.startElementId, conn?.endElementId
        );
        const start = resolved.startPoint ?? arrow.startPoint;
        const end = resolved.endPoint ?? arrow.endPoint;
        if (findArrowEndpointHandleAt(start, end, point, radius)) return;
        const existing = findWaypointHandleAt(arrow.waypoints, point, radius);
        if (existing >= 0) {
          const wps = [...(arrow.waypoints ?? [])];
          wps.splice(existing, 1);
          applyOperations([{ kind: "connector.presentation", id: arrow.id, presentation: { waypoints: wps } }]);
          return;
        }
        const wps = [...(arrow.waypoints ?? [])];
        wps.splice(waypointInsertSlot(start, wps, end, point), 0, point);
        applyOperations([{ kind: "connector.presentation", id: arrow.id, presentation: { waypoints: wps } }]);
        return;
      }
      setSelectedElementIds([clickedElement.id]);
      onTextEdit(clickedElement as TextElement);
    }
  };

  const getCoordinates = (event: React.MouseEvent<HTMLCanvasElement>): Point => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };

    const rect = canvas.getBoundingClientRect();
    return {
      x: (event.clientX - rect.left - panOffset.x) / scale,
      y: (event.clientY - rect.top - panOffset.y) / scale
    };
  };

  const createElement = (type: ElementType, start: Point): DrawElement | null => {
    const base = { ...start, id: generateId(), width: 0, height: 0, angle: 0,
      style: { ...defaultStyle }, isSelected: false, text: "", connectionIds: [],
      version: 0, versionNonce: 0, isDeleted: false };
    switch (type) {
      case "freedraw": return { ...base, type, points: [start] };
      case "text": return { ...base, type, width: 200, height: 24 };
      case "frame": return { ...base, type, children: [] };
      case "rectangle": case "ellipse": case "diamond": case "rhombus": return { ...base, type };
      case "line": return { ...base, type, startPoint: start, endPoint: start };
      case "arrow": return { ...base, type, startPoint: start, endPoint: start, connectionId: "",
        startSide: null, endSide: null, direction: "right" };
      default: return null;
    }
  };

  const findElementsInSelectionBox = () => {
    if (!selectionBox) return [];

    return elements
      .filter(element => (
        !element.isDeleted &&
        element.x < selectionBox.startX + selectionBox.width &&
        element.x + element.width > selectionBox.startX &&
        element.y < selectionBox.startY + selectionBox.height &&
        element.y + element.height > selectionBox.startY
      ))
      .map(element => element.id);
  };

  const handleMouseDown = (event: React.MouseEvent<HTMLCanvasElement>) => {
    if (event.button !== 0 || isPanning) return;
    const point = getCoordinates(event);
    if (!canEdit) {
      const hit = findElementAtPosition(point);
      setSelectedElementIds(hit && !hit.isDeleted ? [hit.id] : []);
      return;
    }
    beginGesture();
    gestureIds.current = [...selectedElementIds];
    setStartPoint(point);
    if (tool !== 'arrow') {
      setHoveredElement(null);
      setArrowStartPoint(null);
      setArrowEndPoint(null);
    }

    if (tool === 'eraser') {
      erased.current.clear();
      setIsDrawing(true);
      return;
    }

    const isMouseOnRotationHandle = tool === 'selection' && checkRotateHandle(point);
    if (selectedElementIds.length > 0 && isMouseOnRotationHandle) {
      const bounds = bboxUnion(elements.filter(el => gestureIds.current.includes(el.id) && !el.isDeleted)
        .flatMap(el => getRotatedCorners(el).map(corner => ({ ...corner, width: 0, height: 0 }))));
      if (bounds) {
        setRotationPivot({ x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 });
        return;
      }
    }

    // Waypoint handles (small circles on the routed path) drag pinned
    // intermediate geometry. They are not resize handles, so this runs
    // regardless of checkResizeHandle. Endpoint handles win ties.
    if (tool === 'selection' && selectedElementIds.length === 1) {
      const sel = elements.find(el => el.id === selectedElementIds[0]);
      if (sel && sel.type === 'arrow' && !sel.isDeleted) {
        const arrow = sel as ArrowElement;
        const conn = connections.find(c => c.id === arrow.connectionId);
        const resolved = getConnectedArrowEndPoints(
          elements, arrow, conn?.startElementId, conn?.endElementId
        );
        const start = resolved.startPoint ?? arrow.startPoint;
        const end = resolved.endPoint ?? arrow.endPoint;
        const wpi = findArrowEndpointHandleAt(start, end, point, 10 / scale)
          ? -1
          : findWaypointHandleAt(arrow.waypoints, point, 10 / scale);
        if (wpi >= 0) {
          setWaypointDrag({ arrowId: sel.id, index: wpi, waypoints: arrow.waypoints ?? [] });
          return;
        }
      }
    }

    // Alt+drag on a connector segment: insert a waypoint at the grab point and
    // drag it along the segment normal, so orthogonal segments stay
    // orthogonal. Waypoint/handle grabs above take precedence.
    if (tool === 'selection' && event.altKey && selectedElementIds.length === 1) {
      const sel = elements.find(el => el.id === selectedElementIds[0]);
      if (sel && sel.type === 'arrow' && !sel.isDeleted) {
        const arrow = sel as ArrowElement;
        const conn = connections.find(c => c.id === arrow.connectionId);
        const path = computeArrowPath(arrow, connections, elements);
        const seg = nearestPathSegment(path, point, 10 / scale);
        if (seg >= 0) {
          const resolved = getConnectedArrowEndPoints(
            elements, arrow, conn?.startElementId, conn?.endElementId
          );
          const start = resolved.startPoint ?? arrow.startPoint;
          const end = resolved.endPoint ?? arrow.endPoint;
          const wps = [...(arrow.waypoints ?? [])];
          const slot = waypointInsertSlot(start, wps, end, point);
          wps.splice(slot, 0, point);
          const a = path[seg];
          const b = path[seg + 1];
          const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
          showGesture({ kind: "connector.presentation", id: arrow.id, presentation: { waypoints: wps } });
          setWaypointDrag({
            arrowId: arrow.id,
            index: slot,
            waypoints: wps,
            pin: { anchor: point, nx: -(b.y - a.y) / len, ny: (b.x - a.x) / len },
          });
          return;
        }
      }
    }

    const resizeDir = tool === 'selection' ? checkResizeHandle(point) : null;
    if (resizeDir && selectedElementIds.length > 0) {
      // Arrow endpoint grabs reassign the connector (detach / reattach with
      // snap) instead of resizing stored geometry in place. One end moves;
      // the other is never touched. The grabbed end detaches immediately so
      // the rendered path follows the pointer mid-drag; the mouse-up commit
      // reattaches it (or Escape restores the backup).
      if ((resizeDir === 'start' || resizeDir === 'end') && selectedElementIds.length === 1) {
        const sel = elements.find(el => el.id === selectedElementIds[0]);
        if (sel && sel.type === 'arrow' && !sel.isDeleted) {
          const arrow = sel as ArrowElement;
          const conn = connections.find(c => c.id === arrow.connectionId);
          if (conn) {
            showGesture({ kind: "connection.reconnect", id: conn.id, end: resizeDir, target: { point } });
            setEndpointDrag({ arrowId: arrow.id, connectionId: conn.id, which: resizeDir });
            return;
          }
        }
      }
      setIsResizing(true);
      setResizeDirection(resizeDir);
      return;
    }

    // Connector creation from a connection handle wins over move/resize.
    if (tool === 'arrow') {
      const handleHit = findConnectionHandleAt(elements, point, 10 / scale);
      if (handleHit) {
        setSelectedElementIds([]);
        setIsDrawing(true);
        const newElement = createElement('arrow', handleHit.position);
        if (newElement) {
          (newElement as ArrowElement).startSide = handleHit.side;
          setCurrentElement(newElement);
        }
        setArrowStartPoint({ point: handleHit.position, elementId: handleHit.elementId });
        return;
      }
    }

    const clickedElement = findElementAtPosition(point);
    if (tool === 'selection' && !event.shiftKey && clickedElement && selectedElementIds.includes(clickedElement.id)) {
      setIsTranslating(true);

      return;
    }

    setIsDrawing(true);

    if (tool === 'selection') {
      if (clickedElement && !clickedElement.isDeleted) {
        if (event.shiftKey) {
          setSelectedElementIds(prev =>
            prev.includes(clickedElement.id)
              ? prev.filter(id => id !== clickedElement.id)
              : [...prev, clickedElement.id]
          );
        } else if (!selectedElementIds.includes(clickedElement.id)) {
          setSelectedElementIds([clickedElement.id]);
        }
      } else {
        setSelectionBox({
          startX: point.x,
          startY: point.y,
          width: 0,
          height: 0,
          isActive: true,
        });
        if (!event.shiftKey) setSelectedElementIds([]);
      }
    } else {
      setSelectedElementIds([]);
      // Recompute the arrow start snap here instead of trusting hover state,
      // so a press without a preceding hover still attaches correctly.
      if (tool === 'arrow') {
        const underCursor = findElementAtPosition(point);
        if (underCursor && !underCursor.isDeleted) {
          const snap = calculateClosestBoundaryPoint(underCursor, point);
          setArrowStartPoint(
            snap ? { point: snap, elementId: underCursor.id } : { point, elementId: undefined }
          );
        } else {
          setArrowStartPoint({ point, elementId: undefined });
        }
      }
      const newElement = createElement(tool, point);
      if (newElement) setCurrentElement(newElement);
    }

  };

  const handleMouseMove = (event: React.MouseEvent<HTMLCanvasElement>) => {
    const currentPoint = getCoordinates(event);

    setMyState((prev) => {
      return prev ? { ...prev, cursorPosition: currentPoint } : null;
    });
    if (!canEdit) return;


    if (tool === 'arrow') {
      const elementUnderCursor = findElementAtPosition(currentPoint);
      if (!isDrawing) {
        if (elementUnderCursor) {
          setHoveredElement(elementUnderCursor);
          // Calculate the closest point on the element's boundary to the cursor
          const closestPoint = calculateClosestBoundaryPoint(elementUnderCursor, currentPoint);
          setArrowStartPoint({
            point: closestPoint ?? currentPoint,
            elementId: elementUnderCursor.id
          });
        } else {
          setHoveredElement(null);
          setArrowStartPoint(null);
        }
      }
      else {
        const elementUnderCursor = findElementAtPosition(currentPoint);
        if (elementUnderCursor) {
          setHoveredElement(elementUnderCursor);
          // Calculate the closest point on the element's boundary to the cursor
          const closestPoint = calculateClosestBoundaryPoint(elementUnderCursor, currentPoint);
          setArrowEndPoint({
            point: closestPoint ?? currentPoint,
            elementId: elementUnderCursor.id
          });
        } else {
          setHoveredElement(null);
          setArrowEndPoint(null);
        }
      }
    } else {
      setHoveredElement(null);
      setArrowStartPoint(null);
      setArrowEndPoint(null);
    }

    const transform = transformAt(currentPoint);
    if (transform) {
      showGesture(transform);
      return;
    }

    if (!isDrawing) {
      updateCursor(currentPoint);
      return;
    }

    if (tool === 'eraser' && isDrawing) {
      markErasure(currentPoint);
      showErasure(erased.current);
      return;
    }

    if (tool === 'selection' && selectionBox?.isActive) {
      setSelectionBox(prev => prev ? {
        ...prev,
        width: currentPoint.x - prev.startX,
        height: currentPoint.y - prev.startY
      } : null);
    } else if (currentElement) {
      const updatedElement = updateElement(currentElement, currentPoint, startPoint);
      setCurrentElement(updatedElement);
    }

  };

  const markErasure = (point: Point) => {
    for (const element of committed.elements) {
      if (element.isDeleted || element.type === "opaque") continue;
      if (point.x >= element.x && point.x <= element.x + element.width &&
          point.y >= element.y && point.y <= element.y + element.height) erased.current.add(element.id);
    }
  };

  const transformAt = (point: Point): GesturePreviewOperation | undefined => {
    const delta = { x: point.x - startPoint.x, y: point.y - startPoint.y };
    const id = gestureIds.current[0];
    if (rotationPivot) {
      const angle = (p: Point) => Math.atan2(p.y - rotationPivot.y, p.x - rotationPivot.x);
      const degrees = (angle(point) - angle(startPoint)) * 180 / Math.PI;
      return { kind: "elements.rotate", ids: gestureIds.current, pivot: rotationPivot, degrees };
    }
    if (isResizing && resizeDirection && id) {
      if (resizeDirection === "start" || resizeDirection === "end") {
        return { kind: "line.endpoint", id, end: resizeDirection, point };
      }
      const original = committed.elements.find(el => el.id === id);
      if (original && original.type !== "freedraw" && original.type !== "arrow" && original.type !== "line") {
        return { kind: "element.resizeHandle", id, handle: resizeDirection, delta };
      }
    }
    if (endpointDrag) return { kind: "connection.reconnect", id: endpointDrag.connectionId, end: endpointDrag.which, target: { point } };
    if (waypointDrag) {
      const { arrowId, index, pin } = waypointDrag;
      let target = point;
      if (pin) {
        const t = (point.x - pin.anchor.x) * pin.nx + (point.y - pin.anchor.y) * pin.ny;
        target = { x: pin.anchor.x + pin.nx * t, y: pin.anchor.y + pin.ny * t };
      }
      const waypoints = [...waypointDrag.waypoints];
      waypoints[index] = target;
      return { kind: "connector.presentation", id: arrowId, presentation: { waypoints } };
    }
    if (isTranslating) return { kind: "elements.translate", ids: gestureIds.current, delta };
    return undefined;
  };

  const updateElement = (element: DrawElement, currentPoint: Point, startPoint: Point): DrawElement => {
    const updated = { ...element };
    switch (element.type) {
      case 'freedraw': {
        const previous = element.points;
        const points = previous.length === MAX_STROKE_POINTS
          ? [...previous.slice(0, -1), currentPoint] : [...previous, currentPoint];
        if (updated.type === "freedraw") updated.points = points;
        updated.x = Math.min(element.x, currentPoint.x);
        updated.y = Math.min(element.y, currentPoint.y);
        updated.width = Math.max(element.x + element.width, currentPoint.x) - updated.x;
        updated.height = Math.max(element.y + element.height, currentPoint.y) - updated.y;
        break;
      }

      case 'rectangle':
      case 'ellipse':
      case 'diamond':
      case 'rhombus':
      case 'frame':
        updated.x = Math.min(startPoint.x, currentPoint.x);
        updated.y = Math.min(startPoint.y, currentPoint.y);
        updated.width = Math.abs(currentPoint.x - startPoint.x);
        updated.height = Math.abs(currentPoint.y - startPoint.y);
        break;

      case 'arrow':
      case 'line': {
        if (element.type === 'arrow' && element.startPoint) {
          const start = element.startPoint;
          let direction: 'up' | 'down' | 'left' | 'right' = 'right';

          if (currentPoint.x >= start.x) {
            if (currentPoint.y === start.y)
              direction = 'right';
            else if (currentPoint.y > start.y)
              direction = 'down';
            else
              direction = 'up';
          } else {
            if (currentPoint.y === start.y)
              direction = 'left';
            else if (currentPoint.y > start.y)
              direction = 'down';
            else
              direction = 'up';
          }
          (updated as ArrowElement).direction = direction;
        }
        (updated as ArrowElement | LineElement).endPoint = currentPoint;
        const startX = (updated as ArrowElement | LineElement).startPoint.x;
        const startY = (updated as ArrowElement | LineElement).startPoint.y;
        updated.x = Math.min(startX, currentPoint.x);
        updated.y = Math.min(startY, currentPoint.y);
        updated.width = Math.abs(currentPoint.x - startX);
        updated.height = Math.abs(currentPoint.y - startY);
        break;
      }
    }

    return updated;
  };

  const clearGesture = () => {
    endGesture();
    setCurrentElement(null);
    setIsDrawing(false);
    setEndpointDrag(null);
    setWaypointDrag(null);
    setIsTranslating(false);
    setRotationPivot(null);
    setIsResizing(false);
    setResizeDirection(null);
    setHoveredElement(null);
    setArrowStartPoint(null);
    setArrowEndPoint(null);
    setSelectionBox(null);
    erased.current.clear();
  };

  const snapAt = (point: Point, excluded?: string): OperationEndpoint => {
    const under = findElementAtPosition(point, excluded);
    return under && !under.isDeleted && under.type !== "arrow" && under.type !== "line" && under.type !== "opaque"
      ? { elementId: under.id, point: calculateClosestBoundaryPoint(under, point) ?? point }
      : { point };
  };

  const handleMouseUp = (event: React.MouseEvent<HTMLCanvasElement>) => {
    if (!canEdit || !(isDrawing || isTranslating || rotationPivot || isResizing || endpointDrag || waypointDrag)) return;
    const point = getCoordinates(event);
    try {
      if (endpointDrag) {
        applyOperations([{ kind: "connection.reconnect", id: endpointDrag.connectionId,
          end: endpointDrag.which, target: snapAt(point, endpointDrag.arrowId) }]);
        return;
      }
      const transform = transformAt(point);
      if (transform) {
        applyOperations([transform]);
        return;
      }
      if (tool === "eraser") {
        markErasure(point);
        applyOperations(deleteSelectionOperations(committed, [...erased.current]));
        return;
      }
      if (tool === "selection") {
        if (selectionBox?.isActive) {
          const selected = findElementsInSelectionBox();
          setSelectedElementIds(prev => [...new Set([...prev, ...selected])]);
        }
        return;
      }
      if (!currentElement) return;
      const completed = updateElement(currentElement, point, startPoint);
      const { id, x, y, width, height } = completed;
      const bounds = { x, y, width, height };
      if (completed.type === "arrow") {
        const start = arrowStartPoint?.elementId
          ? { point: arrowStartPoint.point, elementId: arrowStartPoint.elementId }
          : { point: completed.startPoint };
        const end = snapAt(point);
        if (shouldCommitArrow(completed.startPoint, point, Boolean(arrowStartPoint?.elementId || "elementId" in end), 4 / scale)) {
          applyOperations([{ kind: "connection.create", id: generateId(), arrowId: id, start, end }]);
        }
      } else if (completed.type === "text") {
        onTextEdit(completed);
      } else if (completed.type === "line" && (width || height)) {
        applyOperations([{ kind: "primitive.create", id, primitive: { type: "line", start: completed.startPoint, end: completed.endPoint } }]);
      } else if (completed.type === "freedraw" && (width || height)) {
        applyOperations([{ kind: "primitive.create", id, primitive: { type: "freedraw", points: completed.points } }]);
      } else if ((completed.type === "rectangle" || completed.type === "ellipse" || completed.type === "diamond" ||
        completed.type === "rhombus" || completed.type === "frame") && width > 0 && height > 0) {
        applyOperations([{ kind: "primitive.create", id, primitive: { type: completed.type, bounds } }]);
      }
      onElementComplete();
    } finally {
      clearGesture();
    }
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName ?? "")) return;
      clearGesture();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  // Library placement: the sidebar dispatches `flowdraw:place-icon` with an
  // icon id and an optional world point (drop position). Click-to-place
  // centers the component in the current viewport.
  const placeIcon = (iconId: string, world?: Point) => {
    const def = getTechIcon(iconId);
    if (!def) return;
    const canvas = canvasRef.current;
    const W = 104;
    const H = 124;
    const at = world ?? (canvas
      ? {
        x: (canvas.clientWidth / 2 - panOffset.x) / scale,
        y: (canvas.clientHeight / 2 - panOffset.y) / scale,
      }
      : { x: 0, y: 0 });
    const id = generateId();
    if (!applyOperations([{ kind: "component.create", component: {
      id, technology: iconId, placement: { kind: "absolute", point: { x: at.x - W / 2, y: at.y - H / 2 } },
    } }])) return;
    setSelectedElementIds([id]);
    setActiveTool('selection');
  };

  const handleDrop = (event: React.DragEvent<HTMLCanvasElement>) => {
    event.preventDefault();
    const iconId = event.dataTransfer.getData(ICON_DRAG_MIME);
    if (!iconId) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    placeIcon(iconId, {
      x: (event.clientX - rect.left - panOffset.x) / scale,
      y: (event.clientY - rect.top - panOffset.y) / scale,
    });
  };

  const repaint = useRef(() => {});
  useLayoutEffect(() => {
    repaint.current = () => {
      redrawCanvas();
      if (isDrawing) {
        drawCurrentElement(currentElement, canvasRef, panOffset, scale, selectedElementIds, {
          elements,
          start: arrowStartPoint,
          end: arrowEndPoint,
        });
      }
    };
  });
  useLayoutEffect(() => {
    repaint.current();
  }, [elements, connections, scale, panOffset, selectionBox, hoveredElement, arrowStartPoint,
    arrowEndPoint, tool, selectedElementIds, currentElement, isDrawing]);
  // Glyphs decode asynchronously; repaint as each one becomes paintable.
  useEffect(() => subscribeIconLoads(() => repaint.current()), []);

  // Fit-to-content: scale and center the whole diagram in the viewport.
  useEffect(() => {
    const onFit = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const union = bboxUnion(
        elements.filter(el => !el.isDeleted).map(el => ({ x: el.x, y: el.y, width: el.width, height: el.height }))
      );
      if (!union || union.width <= 0 || union.height <= 0) return;
      const { clientWidth, clientHeight } = canvas;
      const pad = 60;
      const bw = union.width + pad * 2;
      const bh = union.height + pad * 2;
      const next = Math.max(
        0.1,
        Math.min(5, Math.min(clientWidth / bw, clientHeight / bh, 2))
      );
      setScale(next);
      setPanOffset({
        x: clientWidth / 2 - (union.x + union.width / 2) * next,
        y: clientHeight / 2 - (union.y + union.height / 2) * next,
      });
    };
    window.addEventListener("flowdraw:fit", onFit);
    return () => window.removeEventListener("flowdraw:fit", onFit);
  }, [elements, setScale, setPanOffset]);

  useEffect(() => {
    const onPlace = (e: Event) => {
      const detail = (e as CustomEvent<{ iconId: string; world?: Point }>).detail;
      if (detail?.iconId) placeIcon(detail.iconId, detail.world);
    };
    window.addEventListener('flowdraw:place-icon', onPlace);
    return () => window.removeEventListener('flowdraw:place-icon', onPlace);
  });

  useEffect(() => {
    const resizeCanvas = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const { clientWidth, clientHeight } = canvas;
      const ratio = window.devicePixelRatio || 1;
      const width = Math.round(clientWidth * ratio);
      const height = Math.round(clientHeight * ratio);
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
      repaint.current();
    };

    window.addEventListener('resize', resizeCanvas);
    resizeCanvas();
    // The sidebar collapses without a window resize; observe the canvas box.
    const canvas = canvasRef.current;
    const observer = canvas && typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(resizeCanvas)
      : null;
    if (canvas && observer) observer.observe(canvas);
    return () => {
      window.removeEventListener('resize', resizeCanvas);
      observer?.disconnect();
    };
  }, []);

  useEffect(() => {
    function peerStateRenderer() {

      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (!ctx) return;
      renderPeerStates(peerStates, canvasRef, panOffset, scale);
    }

    peerStateRenderer();

  }, [peerStates]);

  return (
    <>

      <canvas
        ref={canvasRef}
        id="flowdraw-canvas"
        className="w-full h-full touch-none"
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        onDoubleClick={handleDoubleClick}
        onContextMenu={handleContextMenu}
        onDragOver={(e) => e.preventDefault()}
        onDrop={handleDrop}
      />

      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          items={menu.items}
          onClose={() => setMenu(null)}
        />
      )}

      {
        peerStates.map((peer) => {
          return (
            <PeerCursor
              key={peer.peerId}
              position={peer.cursorPosition}
              name={peer.peerName}
              color={peer.peerColor}
            />
          );
        })
      }

    </>

  );
};

export default Canvas;

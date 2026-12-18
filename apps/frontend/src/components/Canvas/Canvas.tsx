import React, { useRef, useState, useEffect } from 'react';
import { ArrowElement, DrawElement, ElementType, IconElement, LineElement, Point, ResizeDirection, TextElement } from '../../types';
import { calculateClosestBoundaryPoint, generateId } from '../../utils/helpers';
import { useDrawOnCanvas } from '../../hooks/useDrawOnCanvas';
import { useCursorUtils } from '../../hooks/useCursorUtils';
import { useRotateAndResizeElements } from '../../hooks/useRotateAndResizeElements';
import { TranslatingStartState } from '../../types';
import { useTranslateElements } from '../../hooks/useTranslateElements';
import { useCanvasContext } from '../../contexts/CanvasContext/CanvasContext';
import { defaultStyle } from '../../constants';
import { Connection } from '../../types';
import { flushSync } from 'react-dom';
import { useWebRTC } from '../../hooks/useWebRTC';
import { renderPeerStates } from '../../hooks/useRender/renderPeerStates';
import PeerCursor from '../DrawingApp/PeerCursor/PeerCursor';
import { drawCurrentElement } from '../../utils/drawCurrentElement';
import { getTechIcon } from '../../icons/techIcons';
import { subscribeIconLoads } from '../../icons/iconImageCache';
import { ICON_DRAG_MIME } from '../ComponentLibrary';
import { inferSide } from '../../utils/anchors';
import { findConnectionHandleAt, shouldCommitArrow } from '../../utils/connectionHandles';
import {
  applyShapePatches,
  findArrowEndpointHandleAt,
  findWaypointHandleAt,
  reassignEndpoint,
  waypointInsertSlot,
  type ArrowEnd,
} from '../../utils/connectionEdit';
import { getConnectedArrowEndPoints } from '../../utils/geometry';
import { computeArrowPath } from '../../hooks/useRender/renderArrow';
import { nearestPathSegment } from '../../utils/connectionEdit';
import {
  alignElements,
  bboxUnion,
  bringForward,
  distributeElements,
  duplicateElements,
  sendBackward,
  wrapInFrame,
} from '../../utils/diagramOps';
import ContextMenu, { MENU_DIVIDER, type ContextMenuItem } from '../ContextMenu';

type CanvasProps = {
  canEdit: boolean;
  peerCanEditRef: React.MutableRefObject<Record<string, boolean>>;
  channelVersion: number;
  setPeerElements: React.Dispatch<React.SetStateAction<DrawElement[]>>;
  setPeerConnections: React.Dispatch<React.SetStateAction<Connection[]>>;
};

const Canvas: React.FC<CanvasProps> = ({ canEdit, peerCanEditRef, channelVersion, setPeerElements, setPeerConnections }) => {

  const {
    elements,
    setElements,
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
    connections,
    setConnections
  } = useCanvasContext();

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [isDrawing, setIsDrawing] = useState(false);
  const [isResizing, setIsResizing] = useState(false);
  const [isTranslating, setIsTranslating] = useState(false);
  const [isRotating, setIsRotating] = useState(false);
  const [startPoint, setStartPoint] = useState<Point>({ x: 0, y: 0 });
  const [currentElement, setCurrentElement] = useState<DrawElement | null>(null);
  const [resizeDirection, setResizeDirection] = useState<ResizeDirection>(null);
  const [isEditingArrow, setIsEditingArrow] = useState(false);
  // Slice 4: endpoint / waypoint reassignment drags on the selected arrow.
  const [endpointDrag, setEndpointDrag] = useState<{ arrowId: string; which: ArrowEnd } | null>(null);
  const [waypointDrag, setWaypointDrag] = useState<{
    arrowId: string;
    index: number;
    /** Elbow-preserving segment drag: project onto the segment normal. */
    pin?: { anchor: Point; nx: number; ny: number };
  } | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; items: ContextMenuItem[] } | null>(null);
  const dragBackup = useRef<{ arrow: ArrowElement; connection: Connection } | null>(null);

  const { redrawCanvas } = useDrawOnCanvas(canvasRef, isDrawing, currentElement);
  const { updateCursor, checkResizeHandle, checkRotateHandle, findElementAtPosition } = useCursorUtils(canvasRef);
  const { resizeElements, rotateElements, setOriginalElements, setRotationStartPoint } = useRotateAndResizeElements();
  const { translateElements, setTranslationStartPositions } = useTranslateElements();

  const { peerStates, setMyState, peerIdRef } = useWebRTC({ currentElement, isDrawing, canEdit, peerCanEditRef, channelVersion, setPeerElements, setPeerConnections });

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
      const setArrow = (patch: Partial<ArrowElement>) =>
        setElements(prev => prev.map(el =>
          el.id === arrow.id && el.type === 'arrow' ? { ...el, ...patch } : el
        ));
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
          action: () => setElements(prev => alignElements(prev, ids, mode)),
        });
      });
      items.push({
        label: 'Distribute horizontally',
        disabled: live.length < 3,
        action: () => setElements(prev => distributeElements(prev, ids, 'horizontal')),
      });
      items.push({
        label: 'Distribute vertically',
        disabled: live.length < 3,
        action: () => setElements(prev => distributeElements(prev, ids, 'vertical')),
      });
      items.push({
        label: 'Wrap in container…',
        action: () => {
          const { elements: next, frameId } = wrapInFrame(elements, ids, 'Container', generateId);
          setElements(() => next);
          if (frameId) setSelectedElementIds([frameId]);
        },
      });
      items.push(MENU_DIVIDER);
    }

    items.push({
      label: 'Bring forward',
      action: () => setElements(prev => bringForward(prev, ids)),
    });
    items.push({
      label: 'Send backward',
      action: () => setElements(prev => sendBackward(prev, ids)),
    });
    items.push({
      label: 'Duplicate',
      hint: 'Ctrl+D',
      action: () => {
        const { elements: next, connections: nextConns, newIds } = duplicateElements(
          elements, connections, ids, generateId
        );
        if (newIds.length === 0) return;
        setElements(() => next);
        setConnections(() => nextConns);
        setSelectedElementIds(newIds);
      },
    });
    items.push({
      label: 'Delete',
      hint: 'Del',
      danger: true,
      action: () => {
        setElements(prev => prev.map(el => {
          if (ids.includes(el.id)) return { ...el, isDeleted: true, isSelected: false };
          if (el.type === 'frame') {
            const kept = el.children.filter(child => !ids.includes(child));
            if (kept.length !== el.children.length) return { ...el, children: kept };
          }
          return el;
        }));
        setConnections(prev => prev.map(c => {
          const startGone = c.startElementId ? ids.includes(c.startElementId) : false;
          const endGone = c.endElementId ? ids.includes(c.endElementId) : false;
          if (startGone && endGone) return { ...c, isDeleted: true };
          const next = { ...c };
          if (startGone) { next.startElementId = undefined; next.startAngle = undefined; }
          if (endGone) { next.endElementId = undefined; next.endAngle = undefined; }
          return next;
        }));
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
          setElements(prev =>
            prev.map(el =>
              el.id === arrow.id && el.type === 'arrow' ? { ...el, waypoints: wps } : el
            )
          );
          return;
        }
        const wps = [...(arrow.waypoints ?? [])];
        wps.splice(waypointInsertSlot(start, wps, end, point), 0, point);
        setElements(prev =>
          prev.map(el =>
            el.id === arrow.id && el.type === 'arrow' ? { ...el, waypoints: wps } : el
          )
        );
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
    const id = generateId();

    // All elements can have text, so always call onTextEdit if tool is 'text'
    if (type === 'text') {
      const textElement: DrawElement = {
        id,
        type: 'text',
        x: start.x,
        y: start.y,
        width: 200,
        height: 24,
        angle: 0,
        style: { ...defaultStyle },
        isSelected: true,
        text: '',
        connectionIds: [],
        version: Date.now(),
        versionNonce: Math.random(),
        isDeleted: false
      };
      onTextEdit(textElement as TextElement);
      return textElement;
    }

    // For other types, create the element and call onTextEdit if tool is 'text'
    let element: DrawElement | null = null;
    switch (type) {
      case 'freedraw':
        element = {
          id,
          type: 'freedraw',
          points: [start],
          x: start.x,
          y: start.y,
          width: 0,
          height: 0,
          angle: 0,
          style: { ...defaultStyle },
          isSelected: false,
          text: '',
          connectionIds: [],
          version: Date.now(),
          versionNonce: Math.random(),
          isDeleted: false
        };
        break;
      case 'rectangle':
        element = {
          id,
          type: 'rectangle',
          x: start.x,
          y: start.y,
          width: 0,
          height: 0,
          angle: 0,
          style: { ...defaultStyle },
          isSelected: false,
          text: '',
          connectionIds: [],
          version: Date.now(),
          versionNonce: Math.random(),
          isDeleted: false
        };
        break;
      case 'ellipse':
        element = {
          id,
          type: 'ellipse',
          x: start.x,
          y: start.y,
          width: 0,
          height: 0,
          angle: 0,
          style: { ...defaultStyle },
          isSelected: false,
          text: '',
          connectionIds: [],
          version: Date.now(),
          versionNonce: Math.random(),
          isDeleted: false
        };
        break;
      case 'arrow':
        element = {
          id,
          type: 'arrow',
          startPoint: start,
          endPoint: start,
          x: start.x,
          y: start.y,
          width: 0,
          height: 0,
          angle: 0,
          style: { ...defaultStyle },
          isSelected: false,
          text: '',
          connectionId: "",
          startSide: null,
          endSide: null,
          direction: "right",
          connectionIds: [],
          version: Date.now(),
          versionNonce: Math.random(),
          isDeleted: false
        };
        break;
      case 'line':
        element = {
          id,
          type: 'line',
          startPoint: start,
          endPoint: start,
          x: start.x,
          y: start.y,
          width: 0,
          height: 0,
          angle: 0,
          style: { ...defaultStyle },
          isSelected: false,
          text: '',
          connectionIds: [],
          version: Date.now(),
          versionNonce: Math.random(),
          isDeleted: false
        };
        break;
      case 'diamond':
        element = {
          id,
          type: 'diamond',
          x: start.x,
          y: start.y,
          width: 0,
          height: 0,
          angle: 0,
          style: { ...defaultStyle },
          isSelected: false,
          text: '',
          connectionIds: [],
          version: Date.now(),
          versionNonce: Math.random(),
          isDeleted: false
        };
        break;
      case 'rhombus':
        element = {
          id,
          type: 'rhombus',
          x: start.x,
          y: start.y,
          width: 0,
          height: 0,
          angle: 0,
          style: { ...defaultStyle },
          isSelected: false,
          text: '',
          connectionIds: [],
          version: Date.now(),
          versionNonce: Math.random(),
          isDeleted: false
        };
        break;
      default:
        return null;
    }

    return element;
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
    const point = getCoordinates(event);
    if (!canEdit) {
      const hit = findElementAtPosition(point);
      setSelectedElementIds(hit && !hit.isDeleted ? [hit.id] : []);
      return;
    }
    setStartPoint(point);
    if (tool !== 'arrow') {
      setHoveredElement(null);
      setArrowStartPoint(null);
      setArrowEndPoint(null);
    }

    if (tool === 'eraser') {
      setIsDrawing(true);
      return;
    }

    const isMouseOnRotationHandle = checkRotateHandle(point);
    if (selectedElementIds.length > 0 && isMouseOnRotationHandle) {
      setIsRotating(true);
      setRotationStartPoint(point);
      return;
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
          const conn = connections.find(c => c.id === (sel as ArrowElement).connectionId);
          dragBackup.current = conn
            ? { arrow: { ...(sel as ArrowElement) }, connection: { ...conn } }
            : null;
          setWaypointDrag({ arrowId: sel.id, index: wpi });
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
          dragBackup.current = conn
            ? { arrow: { ...(sel as ArrowElement) }, connection: { ...conn } }
            : null;
          setElements(prev =>
            prev.map(el =>
              el.id === arrow.id && el.type === 'arrow' ? { ...el, waypoints: wps } : el
            )
          );
          setWaypointDrag({
            arrowId: arrow.id,
            index: slot,
            pin: { anchor: point, nx: -(b.y - a.y) / len, ny: (b.x - a.x) / len },
          });
          return;
        }
      }
    }

    const resizeDir = checkResizeHandle(point);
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
            dragBackup.current = { arrow: { ...arrow }, connection: { ...conn } };
            const detached = reassignEndpoint(arrow, conn, resizeDir, { point }, elements);
            setElements(prev =>
              applyShapePatches(
                prev.map(el => (el.id === arrow.id ? detached.arrow : el)),
                detached.shapePatches
              )
            );
            setConnections(prev => prev.map(c => (c.id === detached.connection.id ? detached.connection : c)));
            setEndpointDrag({ arrowId: arrow.id, which: resizeDir });
            return;
          }
        }
      }
      setIsResizing(true);
      setResizeDirection(resizeDir);
      setOriginalElements(elements.filter(el => selectedElementIds.includes(el.id)));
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
    if (selectedElementIds.length > 0 && clickedElement && selectedElementIds.includes(clickedElement.id)) {
      setIsTranslating(true);

      if (clickedElement && !clickedElement.isDeleted) {
        if (event.shiftKey) {
          setSelectedElementIds(prev =>
            prev.includes(clickedElement.id)
              ? prev.filter(id => id !== clickedElement.id)
              : [...prev, clickedElement.id]
          );
        }
      }

      const positions: Record<string, TranslatingStartState> = {};
      elements.forEach(el => {
        if (selectedElementIds.includes(el.id)) {
          positions[el.id] = { x: el.x, y: el.y };
          if (el.type === 'arrow' || el.type === 'line') {
            positions[el.id] = { ...positions[el.id], startPoint: el.startPoint, endPoint: el.endPoint };
          }
          else if (el.type === 'freedraw') {
            positions[el.id] = { ...positions[el.id], points: el.points };
          }
        }
      });
      setTranslationStartPositions(positions);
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

    const deltaX = currentPoint.x - startPoint.x;
    const deltaY = currentPoint.y - startPoint.y;

    if (tool === 'arrow' || isEditingArrow) {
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

    if (isRotating) {
      rotateElements(currentPoint);
      redrawCanvas();
      return;
    }

    if (isResizing && resizeDirection) {
      resizeElements(resizeDirection, startPoint, currentPoint);
      redrawCanvas();
      return;
    }

    // Live endpoint drag: the grabbed end follows the pointer; the commit on
    // mouse-up decides detach vs reattach. The far end is never touched.
    if (endpointDrag) {
      const { arrowId, which } = endpointDrag;
      setElements(prev =>
        prev.map(el => {
          if (el.id !== arrowId || el.type !== 'arrow') return el;
          return which === 'start'
            ? { ...el, startPoint: { ...currentPoint } }
            : { ...el, endPoint: { ...currentPoint } };
        })
      );
      redrawCanvas();
      return;
    }

    // Live waypoint drag: pinned intent follows the pointer absolutely, so it
    // survives subsequent node moves unchanged. Segment drags (pin) project
    // onto the segment normal, preserving elbows.
    if (waypointDrag) {
      const { arrowId, index, pin } = waypointDrag;
      let next = { ...currentPoint };
      if (pin) {
        const t = (currentPoint.x - pin.anchor.x) * pin.nx + (currentPoint.y - pin.anchor.y) * pin.ny;
        next = { x: pin.anchor.x + pin.nx * t, y: pin.anchor.y + pin.ny * t };
      }
      const target = next;
      setElements(prev =>
        prev.map(el => {
          if (el.id !== arrowId || el.type !== 'arrow') return el;
          const wps = [...(el.waypoints ?? [])];
          if (index < 0 || index >= wps.length) return el;
          wps[index] = { ...target };
          return { ...el, waypoints: wps };
        })
      );
      redrawCanvas();
      return;
    }

    if (isTranslating) {
      translateElements(deltaX, deltaY);
      redrawCanvas();
      return;
    }

    if (!isDrawing) {
      updateCursor(currentPoint);
      return;
    }

    if (tool === 'eraser' && isDrawing) {
      let elementsChanged = false;

      // Check all elements for intersection with eraser
      setElements(prevElements => {
        return prevElements.map(element => {
          // For other elements, check if current point is inside the element
          if (
            currentPoint.x >= element.x &&
            currentPoint.x <= element.x + element.width &&
            currentPoint.y >= element.y &&
            currentPoint.y <= element.y + element.height
          ) {
            elementsChanged = true;
            return { ...element, isMarkedForDeletion: true };
          }

          return element;
        });
      });

      if (elementsChanged) {
        redrawCanvas();
      }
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

    redrawCanvas();
    drawCurrentElement(currentElement, canvasRef, panOffset, scale, selectedElementIds, {
      elements,
      start: arrowStartPoint,
      end: arrowEndPoint,
    });
  };

  const updateElement = (element: DrawElement, currentPoint: Point, startPoint: Point): DrawElement => {
    const updated = { ...element };
    switch (element.type) {
      case 'freedraw': {
        // Add the new point to the points array
        const points = [...(element.points || []), currentPoint];
        // Update bounding box
        const xs = points.map(p => p.x);
        const ys = points.map(p => p.y);
        if (updated.type === "freedraw") updated.points = points;
        updated.x = Math.min(...xs);
        updated.y = Math.min(...ys);
        updated.width = Math.max(...xs) - updated.x;
        updated.height = Math.max(...ys) - updated.y;
        break;
      }

      case 'rectangle':
      case 'ellipse':
      case 'diamond':
      case 'rhombus':
        updated.width = currentPoint.x - startPoint.x;
        updated.height = currentPoint.y - startPoint.y;
        if (updated.width < 0) {
          updated.x = currentPoint.x;
          updated.width = Math.abs(updated.width);
        }
        if (updated.height < 0) {
          updated.y = currentPoint.y;
          updated.height = Math.abs(updated.height);
        }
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

  const handleMouseUp = (event: React.MouseEvent<HTMLCanvasElement>) => {
    if (!canEdit) return;

    // Endpoint reassignment commit: snap the dragged end, detach from the old
    // shape and attach to the new one (or free canvas). Single commit, so undo
    // restores the pre-drag attachment in one step.
    if (endpointDrag) {
      const { arrowId, which } = endpointDrag;
      const point = getCoordinates(event);
      const arrow = elements.find(el => el.id === arrowId);
      const conn = arrow && arrow.type === 'arrow'
        ? connections.find(c => c.id === arrow.connectionId)
        : undefined;
      if (arrow && arrow.type === 'arrow' && conn) {
        const under = findElementAtPosition(point, arrowId);
        const snapTarget = under && !under.isDeleted && under.type !== 'arrow' && under.type !== 'line'
          ? { point: calculateClosestBoundaryPoint(under, point) ?? point, elementId: under.id }
          : { point };
        const { arrow: nextArrow, connection: nextConn, shapePatches } = reassignEndpoint(
          arrow, conn, which, snapTarget, elements
        );
        setElements(prev =>
          applyShapePatches(
            prev.map(el => (el.id === arrowId ? nextArrow : el)),
            shapePatches
          )
        );
        setConnections(prev => prev.map(c => (c.id === nextConn.id ? nextConn : c)));
      }
      setEndpointDrag(null);
      dragBackup.current = null;
    } else if (waypointDrag) {
      // Waypoint positions already tracked the pointer; nothing to snap.
      setWaypointDrag(null);
      dragBackup.current = null;
    } else if (isDrawing && tool === 'arrow' && currentElement?.type === 'arrow') {
      // Commit release-exact geometry: the pointer may have moved since the
      // last mousemove render.
      const newArrow = updateElement({ ...currentElement }, getCoordinates(event), startPoint) as ArrowElement;
      const connectionId = generateId();
      newArrow.connectionId = connectionId;

      // Initialize connection with required fields
      const newConnection: Connection = {
        id: connectionId,
        arrowElementId: newArrow.id,
        startElementId: undefined,
        endElementId: undefined,
        startAngle: undefined,
        endAngle: undefined,
        version: Date.now(),
        versionNonce: Math.random(),
        isDeleted: false
      };

      // Handle start element if exists
      if (arrowStartPoint?.elementId) {
        const startElement = elements.find(el => el.id === arrowStartPoint.elementId);
        if (startElement) {
          newArrow.startSide = inferSide(startElement, arrowStartPoint.point);
          newConnection.startElementId = startElement.id;
          newConnection.startAngle = Math.atan2(
            arrowStartPoint.point.y - (startElement.y + startElement.height / 2),
            arrowStartPoint.point.x - (startElement.x + startElement.width / 2)
          );

          // Update start element's connectionIds
          setElements(prev =>
            prev.map(el =>
              el.id === startElement.id
                ? { ...el, connectionIds: [...el.connectionIds, connectionId] }
                : el
            )
          );
        }
      }

      // Handle end element if exists
      if (arrowEndPoint?.elementId) {
        const endElement = elements.find(el => el.id === arrowEndPoint.elementId);
        if (endElement) {
          newArrow.endSide = inferSide(endElement, arrowEndPoint.point);
          newConnection.endElementId = endElement.id;
          newConnection.endAngle = Math.atan2(
            arrowEndPoint.point.y - (endElement.y + endElement.height / 2),
            arrowEndPoint.point.x - (endElement.x + endElement.width / 2)
          );

          // Update end element's connectionIds
          setElements(prev =>
            prev.map(el =>
              el.id === endElement.id
                ? { ...el, connectionIds: [...el.connectionIds, connectionId] }
                : el
            )
          );
        }
      }

      // Drop accidental clicks: free endpoints need a real drag distance.
      // Attached connectors always commit.
      const attached = Boolean(newConnection.startElementId || newConnection.endElementId);
      if (!shouldCommitArrow(newArrow.startPoint, newArrow.endPoint, attached, 4 / scale)) {
        setCurrentElement(null);
        setArrowStartPoint(null);
        setArrowEndPoint(null);
        return;
      }

      flushSync(() => {
        setElements(prev => [...prev, newArrow]);
        setConnections(prev => [...prev, newConnection]);
      });

      setCurrentElement(null);
    } else if (isEditingArrow) {
      if (selectedElementIds && selectedElementIds[0]) {
        const arrow = elements.find(e => e.id === selectedElementIds[0]);
        if (arrow && arrow.type === 'arrow') {
        }
      }
    } else if (isDrawing && currentElement && tool !== 'selection') { //insert other types of new elements to elements array
      setElements(prev => [...prev, currentElement]);
    }

    setIsEditingArrow(false);
    setHoveredElement(null);

    if (tool === 'eraser' && isDrawing) {
      // Remove elements marked for deletion (including freedraw)
      setElements(prevElements => prevElements.filter(el => !el.isMarkedForDeletion));
      setIsDrawing(false);
      return;
    }
    if (isRotating) {
      setIsRotating(false);
      setRotationStartPoint(null);
    }
    if (isResizing) {
      setIsResizing(false);
      setResizeDirection(null);
      setOriginalElements([]);
    } else if (isTranslating) {
      setIsTranslating(false);
      setTranslationStartPositions({});
    } else if (isDrawing) {
      if (tool === 'selection' && selectionBox?.isActive) {
        const selectedElements = findElementsInSelectionBox();
        setSelectedElementIds(prev => [...new Set([...prev, ...selectedElements])]);
        setSelectionBox(null);
      }
    }

    if (isDrawing || isTranslating) {
      setIsDrawing(false);
      setCurrentElement(null);
      onElementComplete();
    }
  };

  // Escape cancels an in-progress creation without leaving entities behind,
  // or aborts an endpoint / waypoint drag, restoring the pre-drag attachment.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const tag = (document.activeElement?.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea') return;
      if (endpointDrag || waypointDrag) {
        const backup = dragBackup.current;
        if (backup) {
          setElements(prev => prev.map(el => (el.id === backup.arrow.id ? backup.arrow : el)));
          setConnections(prev => prev.map(c => (c.id === backup.connection.id ? backup.connection : c)));
        }
        setEndpointDrag(null);
        setWaypointDrag(null);
        dragBackup.current = null;
        return;
      }
      if (currentElement && (tool === 'arrow' || isDrawing)) {
        setCurrentElement(null);
        setIsDrawing(false);
        setArrowStartPoint(null);
        setArrowEndPoint(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [currentElement, tool, isDrawing, endpointDrag, waypointDrag]);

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
        x: (canvas.width / 2 - panOffset.x) / scale,
        y: (canvas.height / 2 - panOffset.y) / scale,
      }
      : { x: 0, y: 0 });
    const id = generateId();
    const icon: IconElement = {
      id,
      type: 'icon',
      icon: iconId,
      x: at.x - W / 2,
      y: at.y - H / 2,
      width: W,
      height: H,
      angle: 0,
      style: { ...defaultStyle, strokeColor: def.brandColor, backgroundColor: 'transparent', fillStyle: 'solid' },
      isSelected: true,
      text: def.name,
      connectionIds: [],
      version: Date.now(),
      versionNonce: Math.random(),
      isDeleted: false,
    };
    setElements(prev => [...prev, icon]);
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

  // Glyphs decode asynchronously; repaint as each one becomes paintable.
  useEffect(() => subscribeIconLoads(() => redrawCanvas()), [redrawCanvas]);

  // Fit-to-content: scale and center the whole diagram in the viewport.
  useEffect(() => {
    const onFit = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const union = bboxUnion(
        elements.filter(el => !el.isDeleted).map(el => ({ x: el.x, y: el.y, width: el.width, height: el.height }))
      );
      if (!union || union.width <= 0 || union.height <= 0) return;
      const pad = 60;
      const bw = union.width + pad * 2;
      const bh = union.height + pad * 2;
      const next = Math.max(
        0.1,
        Math.min(5, Math.min(canvas.width / bw, canvas.height / bh, 2))
      );
      setScale(next);
      setPanOffset({
        x: canvas.width / 2 - (union.x + union.width / 2) * next,
        y: canvas.height / 2 - (union.y + union.height / 2) * next,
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
      canvas.width = canvas.offsetWidth;
      canvas.height = canvas.offsetHeight;
      redrawCanvas();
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
      renderPeerStates(peerStates, canvasRef, panOffset, scale, peerIdRef);
    }

    peerStateRenderer();

  }, [peerStates]);

  useEffect(() => {
    redrawCanvas();
    if (arrowStartPoint && arrowEndPoint) {
      drawCurrentElement(currentElement, canvasRef, panOffset, scale, selectedElementIds, {
        elements,
        start: arrowStartPoint,
        end: arrowEndPoint,
      });
    }
  }, [elements, scale, panOffset, selectionBox, hoveredElement, arrowStartPoint, arrowEndPoint, tool]);

  useEffect(() => {
    setElements(prev =>
      prev.map(el => ({
        ...el,
        isSelected: selectedElementIds.includes(el.id)
      }))
    );
  }, [selectedElementIds]);

  useEffect(() => {
    if (selectedElementIds.length === 1) {
      const element = elements.find(el => el.id === selectedElementIds[0]);
      if (element && element.type === 'arrow') {
        setIsEditingArrow(true);
      }
    }
  }, [selectedElementIds]);

  // useEffect(()=>{
  //   console.log({elements, connections});
  // }, [elements, connections]);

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
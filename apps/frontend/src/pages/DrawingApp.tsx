import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ElementType, ArrowPoint, DrawElement, Connection, Point, ElementStyle } from "../types";
import { useElementOperations } from "../hooks/useElementOperations";
import { CanvasProvider } from "../contexts/CanvasContext/CanvasProvider";
import Canvas from "../components/Canvas/Canvas";
import TextEditor from "../components/TextEditor";
import { Inspector } from "../components/EditorShell/Inspector";
import type { GeometryPatch } from "../components/EditorShell/Inspector";
import { SlashPicker } from "../components/EditorShell/SlashPicker";
import { buildContextRefs, mergeContextRefs } from "../assistant/contextRefs";
import type { AssistantContextRef } from "../assistant/types";
import Toolbar from "../components/Toolbar/Toolbar";
import ZoomPanel from "../components/ZoomPanel";
import { getItemLocalStorage, setItemLocalStorage } from "../utils/localStorage";
import { normalizeConnection, normalizeElement } from "../utils/legacyNormalize";
import { diagramRequestTimeout, getSessionForLoad, readDiagramArrays } from "../utils/diagramLoading";
import { useDiagramContext } from "../contexts/DiagramContext/DiagramContext";
import { useNavigate } from "react-router-dom";
import { useWebsocketSignaling } from "../hooks/useWebsocketSignaling";
import ButtonGroup from "../components/DrawingApp/ButtonGroup/ButtonGroup";
import { EditorHeader } from "../components/EditorShell/EditorHeader";
import type { SaveStatus } from "../components/EditorShell/EditorHeader";
import { ActivityBar } from "../components/EditorShell/ActivityBar";
import { CanvasUndoRedo } from "../components/EditorShell/CanvasUndoRedo";
import { LibraryFlyout } from "../components/EditorShell/LibraryFlyout";
import { AssistantPanel } from "../components/Assistant/AssistantPanel";
import { HistoryPanel, LayersPanel, SettingsPanel } from "../components/EditorShell/SidePanels";
import {
    clampAssistantWidth,
    loadLayout,
    resetLayout,
    saveLayout,
} from "../editor/layout";
import type { SidePanelId } from "../editor/layout";
import { useDiagramSave } from "../hooks/useDiagramSave";
import { useAppearance } from "../utils/appearance";
import { workspaceApi, workspaceError } from "../utils/workspaceApi";
import { toast } from "sonner";
import axios from "axios";
import Loading from "./Loading";
import { mergeElements } from "../webrtc/mergeElements";
import { mergeConnections } from "../webrtc/mergeConnections";
import { alignElements, distributeElements, moveWithFrames } from "../utils/diagramOps";

// TODO:
// 1. Add support for UML Diagrams
// 2. Fix webrtc bugs
// 3. Fix arrow stuff

function areEqual(a: DrawElement[], b: DrawElement[]) {
    return JSON.stringify(a) === JSON.stringify(b);
}

function areConnectionsEqual(a: Connection[], b: Connection[]) {
    return JSON.stringify(a) === JSON.stringify(b);
}

function DrawingApp() {

    type Snapshot = { elements: DrawElement[]; connections: Connection[] };
    const { currentDiagramId } = useDiagramContext();
    const navigate = useNavigate();

    const { peerConnectionsRef, peerIdRef, dataChannelsRef, peerColorRef, peerNameRef, peerCanEditRef, channelVersion } = useWebsocketSignaling();

    const [loading, setLoading] = useState<boolean>(true);
    const [loadAttempt, setLoadAttempt] = useState(0);
    const [loadIssue, setLoadIssue] = useState<"cached" | "unavailable" | null>(null);

    const initializeElements = () => {
        if (!currentDiagramId) return [];
        const stored = getItemLocalStorage(`${currentDiagramId}_elements`);
        return Array.isArray(stored)
            ? stored.map(normalizeElement).filter((el): el is DrawElement => el !== null)
            : [];
    };

    const initializeConnections = () => {
        if (!currentDiagramId) return [];
        const stored = getItemLocalStorage(`${currentDiagramId}_connections`);
        return Array.isArray(stored)
            ? stored.map(normalizeConnection).filter((conn): conn is Connection => conn !== null)
            : [];
    };

    const [elements, setElements] = useState<DrawElement[]>([]);
    const [connections, setConnections] = useState<Connection[]>([]);
    const [libraryOpen, setLibraryOpen] = useState(false);

    // Editor shell state: panel layout persists across reloads; canvas
    // state (zoom, pan, selection, diagram) is untouched by shell changes.
    const [layout, setLayout] = useState(loadLayout);
    const [appearance, setAppearance] = useAppearance();
    const [accessLevel, setAccessLevel] = useState<"OWNER" | "EDIT" | "VIEW" | null>(null);
    const canEdit = accessLevel === "OWNER" || accessLevel === "EDIT";
    const [saveStatus, setSaveStatus] = useState<SaveStatus>("idle");
    const [inviteOpen, setInviteOpen] = useState(false);
    // Assistant context + slash picker (Phase C). Refs hold stable entity
    // ids; labels resolve live so aliveness is always current.
    const [contextRefs, setContextRefs] = useState<AssistantContextRef[]>([]);
    const [slashPos, setSlashPos] = useState<{ x: number; y: number } | null>(null);
    const cursorRef = useRef({ x: 0, y: 0 });
    const { save: saveDiagram, saving: savingDiagram } = useDiagramSave();

    const [undoStack, setUndoStack] = useState<Snapshot[]>([]);
    const [redoStack, setRedoStack] = useState<Snapshot[]>([]);

    const [diagramTitle, setDiagramTitle] = useState<string | null>(null);

    const [activeTool, setActiveTool] = useState<ElementType>('selection');
    const [selectedElementIds, setSelectedElementIds] = useState<string[]>([]);
    const [hoveredElement, setHoveredElement] = useState<DrawElement | null>(null);
    const [arrowStartPoint, setArrowStartPoint] = useState<ArrowPoint | null>(null);
    const [arrowEndPoint, setArrowEndPoint] = useState<ArrowPoint | null>(null);

    const [scale, setScale] = useState<number>(1);
    const [panOffset, setPanOffset] = useState<Point>({ x: 0, y: 0 });
    const [isPanning, setIsPanning] = useState<boolean>(false);
    const [lastMousePos, setLastMousePos] = useState<Point>({ x: 0, y: 0 });

    const [selectionBox, setSelectionBox] = useState<{
        startX: number;
        startY: number;
        width: number;
        height: number;
        isActive: boolean;
    } | null>(null);

    const [editingText, setEditingText] = useState<{
        id: string;
        text: string;
        x: number;
        y: number;
        width: number;
        height: number;
        style: ElementStyle;
    } | null>(null);

    const pushToUndoStack = useCallback((prevElements: DrawElement[], prevConnections: Connection[]) => {
        setUndoStack(stack => {
            const newStack = stack.length >= 50 ? stack.slice(1) : stack;
            return [...newStack, { elements: prevElements, connections: prevConnections }];
        });
        setRedoStack([]);
    }, []);

    const setElementsWithUndo = useCallback((updater: (prev: DrawElement[]) => DrawElement[]) => {
        setElements(prev => {
            const updated = updater(prev);

            const enriched = updated.map(el => {
                const prevEl = prev.find(p => p.id === el.id);
                if (!prevEl) {
                    // New element
                    return {
                        ...el,
                        version: Date.now(),
                        versionNonce: Math.random(),
                        isDeleted: el.isDeleted ?? false,
                    };
                }

                const changed = JSON.stringify(prevEl) !== JSON.stringify(el);
                if (!changed) return el;

                return {
                    ...el,
                    version: Date.now(),
                    versionNonce: Math.random(),
                    isDeleted: el.isDeleted ?? false,
                };
            });

            // Detect deleted elements (present in prev, but not in updated)
            const deleted = prev.filter(p => !updated.find(u => u.id === p.id)).map(deletedEl => ({
                ...deletedEl,
                version: Date.now(),
                versionNonce: Math.random(),
                isDeleted: true,
            }));

            const finalElements = [...enriched, ...deleted];

            if (!areEqual(prev, finalElements)) {
                pushToUndoStack(prev, connections);
                if (currentDiagramId) {
                    setItemLocalStorage(`${currentDiagramId}_elements`, finalElements);
                } else {
                    navigate('/dashboard');
                    return prev;
                }
            }

            return finalElements;
        });
    }, [connections, currentDiagramId, navigate, pushToUndoStack]);

    const setConnectionsWithUndo = useCallback((updater: (prev: Connection[]) => Connection[]) => {
        setConnections(prev => {
            const updated = updater(prev);

            const enriched = updated.map(conn => {
                const prevConn = prev.find(p => p.id === conn.id);
                if (!prevConn) {
                    return {
                        ...conn,
                        version: Date.now(),
                        versionNonce: Math.random(),
                        isDeleted: conn.isDeleted ?? false
                    };
                }

                const changed = JSON.stringify(prevConn) !== JSON.stringify(conn);
                if (!changed) return conn;

                return {
                    ...conn,
                    version: Date.now(),
                    versionNonce: Math.random(),
                    isDeleted: conn.isDeleted ?? false
                };
            });

            const deleted = prev.filter(p => !updated.find(u => u.id === p.id)).map(deletedConn => ({
                ...deletedConn,
                version: Date.now(),
                versionNonce: Math.random(),
                isDeleted: true,
            }));

            const finalConnections = [...enriched, ...deleted];

            if (!areConnectionsEqual(prev, finalConnections)) {
                pushToUndoStack(elements, prev);
                if (currentDiagramId) {
                    setItemLocalStorage(`${currentDiagramId}_connections`, finalConnections);
                } else {
                    navigate('/dashboard');
                    return prev;
                }
            }

            return finalConnections;
        });
    }, [elements, currentDiagramId, navigate, pushToUndoStack]);

    const {
        selectedElements,
        deleteSelectedElements,
        duplicateSelectedElements,
        updateStyle,
    } = useElementOperations({
        elements,
        setElementsWithUndo,
        selectedElementIds,
        setSelectedElementIds,
        connections,
        setConnectionsWithUndo
    });

    const handleUndo = useCallback(() => {
        setUndoStack(prev => {
            if (prev.length === 0) return prev;
            const last = prev[prev.length - 1];
            setRedoStack(stack => [...stack, { elements, connections }]);
            setElements(last.elements);
            setConnections(last.connections);
            return prev.slice(0, -1);
        });
    }, [elements, connections]);

    const handleRedo = useCallback(() => {
        setRedoStack(prev => {
            if (prev.length === 0) return prev;
            const last = prev[prev.length - 1];
            setUndoStack(stack => [...stack, { elements, connections }]);
            setElements(last.elements);
            setConnections(last.connections);
            return prev.slice(0, -1);
        });
    }, [elements, connections]);

    const handleTextEdit = useCallback((element: DrawElement) => {
        setEditingText({
            ...element,
            text: element.text || '',
            style: element.style
        });
    }, []);

    const handleTextSave = useCallback((text: string, style: Partial<ElementStyle>) => {
        if (!editingText) return;
        setElementsWithUndo(prev => prev.map(el =>
            el.id === editingText.id
                ? { ...el, text, style: { ...el.style, ...style } }
                : el
        ));
        setEditingText(null);
        setActiveTool('selection');
    }, [editingText, setElementsWithUndo]);

    const handleElementComplete = useCallback(() => {
        setActiveTool('selection');
    }, []);

    // Shell: apply theme, persist layout. Canvas state is never touched here.
    useEffect(() => {
        saveLayout(layout);
    }, [layout]);

    const handleSave = useCallback(async () => {
        if (!canEdit) return;
        setSaveStatus("saving");
        const ok = await saveDiagram(diagramTitle ?? "");
        setSaveStatus(ok ? "saved" : "error");
    }, [saveDiagram, diagramTitle, canEdit]);

    const handleRename = useCallback(async (title: string) => {
        if (!canEdit || !currentDiagramId || title.trim() === (diagramTitle ?? "")) return;
        try {
            const updated = await workspaceApi<{ title: string }>(`/diagrams/workspace/${encodeURIComponent(currentDiagramId)}/title`, {
                method: "PATCH", data: { title },
            });
            setDiagramTitle(updated.title);
        } catch (error) {
            toast.error(workspaceError(error));
        }
    }, [currentDiagramId, diagramTitle, canEdit]);

    const handleRailSelect = useCallback((panel: SidePanelId | null) => {
        if (panel === "components") {
            const next = !libraryOpen;
            setLibraryOpen(next);
            setLayout(prev => ({
                ...prev,
                activePanel: next ? "components" : (prev.activePanel === "components" ? null : prev.activePanel),
            }));
            return;
        }
        if (panel === "assistant") {
            setLayout(prev => {
                const open = !(prev.activePanel === "assistant" && prev.assistantOpen);
                return { ...prev, assistantOpen: open, activePanel: open ? "assistant" : null };
            });
            return;
        }
        setLayout(prev => ({ ...prev, activePanel: panel }));
    }, [libraryOpen]);

    const aliveIds = useMemo(
        () =>
            new Set([
                ...elements.filter(el => !el.isDeleted).map(el => el.id),
                ...connections.filter(c => !c.isDeleted).map(c => c.id),
            ]),
        [elements, connections]
    );

    const handleAttachSelection = useCallback(() => {
        if (selectedElementIds.length === 0) return;
        const incoming = buildContextRefs(elements, connections, selectedElementIds);
        setContextRefs(prev => mergeContextRefs(prev, incoming));
    }, [elements, connections, selectedElementIds]);

    const handleHoverRef = useCallback((entityId: string | null) => {
        if (!entityId) {
            setHoveredElement(null);
            return;
        }
        setHoveredElement(elements.find(el => el.id === entityId && !el.isDeleted) ?? null);
    }, [elements]);

    const handleFocusRef = useCallback((entityId: string) => {
        const conn = connections.find(c => c.id === entityId && !c.isDeleted);
        const target =
            elements.find(el => el.id === entityId && !el.isDeleted) ??
            (conn ? elements.find(el => el.id === conn.arrowElementId && !el.isDeleted) : undefined);
        const canvas = document.getElementById("flowdraw-canvas");
        if (!target || !canvas) return;
        const cx = target.x + target.width / 2;
        const cy = target.y + target.height / 2;
        setPanOffset({
            x: canvas.offsetWidth / 2 - cx * scale,
            y: canvas.offsetHeight / 2 - cy * scale,
        });
    }, [elements, connections, scale]);

    const handleSelectTool = useCallback((tool: ElementType) => {
        if (isPanning) {
            setIsPanning(false);
            document.body.style.cursor = "default";
        }
        setActiveTool(tool);
    }, [isPanning]);

    const handleTogglePan = useCallback(() => {
        setIsPanning(prev => {
            const next = !prev;
            document.body.style.cursor = next ? "grab" : "default";
            return next;
        });
    }, []);

    // Slice 4: routing style lives on the arrow element, so it persists,
    // undoes, and syncs like any other element field.
    const updateRouting = useCallback((routing: 'orthogonal' | 'straight' | 'curved') => {
        if (selectedElementIds.length !== 1) return;
        setElementsWithUndo(prev => prev.map(el =>
            el.id === selectedElementIds[0] && el.type === 'arrow' && !el.isDeleted
                ? { ...el, routing }
                : el
        ));
    }, [selectedElementIds, setElementsWithUndo]);

    const updateLineStyle = useCallback((lineStyle: 'solid' | 'dashed' | 'dotted') => {
        if (selectedElementIds.length !== 1) return;
        setElementsWithUndo(prev => prev.map(el =>
            el.id === selectedElementIds[0] && (el.type === 'arrow' || el.type === 'line') && !el.isDeleted
                ? { ...el, lineStyle }
                : el
        ));
    }, [selectedElementIds, setElementsWithUndo]);

    const updateStartArrow = useCallback((startArrow: boolean) => {
        if (selectedElementIds.length !== 1) return;
        setElementsWithUndo(prev => prev.map(el =>
            el.id === selectedElementIds[0] && el.type === 'arrow' && !el.isDeleted
                ? { ...el, startArrow }
                : el
        ));
    }, [selectedElementIds, setElementsWithUndo]);

    const updateText = useCallback((text: string) => {
        if (selectedElementIds.length !== 1) return;
        setElementsWithUndo(prev => prev.map(el =>
            el.id === selectedElementIds[0] && !el.isDeleted
                ? { ...el, text }
                : el
        ));
    }, [selectedElementIds, setElementsWithUndo]);

    const updateSingleGeometry = useCallback((patch: GeometryPatch) => {
        if (selectedElementIds.length !== 1) return;
        setElementsWithUndo(prev => prev.map(el =>
            el.id === selectedElementIds[0] && !el.isDeleted
                ? { ...el, ...patch }
                : el
        ));
    }, [selectedElementIds, setElementsWithUndo]);

    const alignSelection = useCallback((mode: 'left' | 'center-x' | 'right' | 'top' | 'center-y' | 'bottom') => {
        setElementsWithUndo(prev => alignElements(prev, selectedElementIds, mode));
    }, [selectedElementIds, setElementsWithUndo]);

    const distributeSelection = useCallback((mode: 'horizontal' | 'vertical') => {
        setElementsWithUndo(prev => distributeElements(prev, selectedElementIds, mode));
    }, [selectedElementIds, setElementsWithUndo]);

    const handleWheel = useCallback((e: WheelEvent) => {
        // Shell chrome (panels, header, dialogs, inputs) scrolls natively;
        // only wheel events over the canvas itself zoom.
        const target = e.target as HTMLElement | null;
        if (target?.closest?.("aside, nav, header, [role='dialog'], input, textarea, select")) {
            return;
        }
        e.preventDefault();
        const newScale = e.deltaY < 0 ? Math.min(scale * 1.1, 5) : Math.max(scale / 1.1, 0.1);
        const mouseX = e.clientX;
        const mouseY = e.clientY;

        const newPanOffset = {
            x: panOffset.x - (mouseX - panOffset.x) * (newScale / scale - 1),
            y: panOffset.y - (mouseY - panOffset.y) * (newScale / scale - 1),
        };

        setScale(newScale);
        setPanOffset(newPanOffset);
    }, [scale, panOffset]);

    const handleKeyDown = useCallback((e: KeyboardEvent) => {
        if (!canEdit && e.code !== "Space") return;
        // Slash-command component picker: canvas focused, not panning, not
        // typing anywhere. Never intercepts text editing or assistant input.
        if (e.key === '/' && !isPanning && !slashPos && document.activeElement === document.body) {
            e.preventDefault();
            setSlashPos({ ...cursorRef.current });
            return;
        }
        if (e.key === 'Delete' || e.key === 'Backspace') {
            if (document.activeElement === document.body) {
                deleteSelectedElements();
            }
        }
        if ((e.key === 'z' || e.key === 'Z') && (e.ctrlKey || e.metaKey)) {
            if (e.shiftKey) handleRedo();
            else handleUndo();
        }
        if (e.key === 'y' && (e.ctrlKey || e.metaKey)) handleRedo();
        if ((e.key === 'd' || e.key === 'D') && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            duplicateSelectedElements();
        }
        if ((e.key === 'a' || e.key === 'A') && (e.ctrlKey || e.metaKey)) {
            if (document.activeElement === document.body) {
                e.preventDefault();
                setSelectedElementIds(elements.filter(el => !el.isDeleted).map(el => el.id));
            }
        }
        // Nudge the selection; Shift = 10px steps.
        if (e.key.startsWith('Arrow') && document.activeElement === document.body) {
            const step = e.shiftKey ? 10 : 1;
            const delta =
                e.key === 'ArrowLeft' ? { x: -step, y: 0 } :
                e.key === 'ArrowRight' ? { x: step, y: 0 } :
                e.key === 'ArrowUp' ? { x: 0, y: -step } :
                e.key === 'ArrowDown' ? { x: 0, y: step } : null;
            if (delta && selectedElementIds.length > 0) {
                e.preventDefault();
                setElementsWithUndo(prev => moveWithFrames(
                    prev,
                    new Map(selectedElementIds.map(id => [id, delta]))
                ));
            }
        }
        if (e.key === ' ' && !isPanning) {
            setIsPanning(true);
            document.body.style.cursor = 'grab';
        }
    }, [canEdit, deleteSelectedElements, duplicateSelectedElements, elements, handleUndo, handleRedo, isPanning, selectedElementIds, setElementsWithUndo, slashPos]);

    const handleKeyUp = useCallback((e: KeyboardEvent) => {
        if (e.key === ' ') {
            setIsPanning(false);
            document.body.style.cursor = 'default';
        }
    }, []);

    const handleMouseDown = useCallback((e: MouseEvent) => {
        if (isPanning) {
            document.body.style.cursor = 'grabbing';
            setLastMousePos({ x: e.clientX, y: e.clientY });
        }
    }, [isPanning]);

    const handleMouseMove = useCallback((e: MouseEvent) => {
        if (isPanning && e.buttons === 1) {
            const dx = e.clientX - lastMousePos.x;
            const dy = e.clientY - lastMousePos.y;
            setPanOffset(prev => ({ x: prev.x + dx, y: prev.y + dy }));
            setLastMousePos({ x: e.clientX, y: e.clientY });
        }
    }, [isPanning, lastMousePos]);

    const handleMouseUp = useCallback(() => {
        if (isPanning) {
            document.body.style.cursor = 'grab';
        }
    }, [isPanning]);

    useEffect(() => {
        const controller = new AbortController();
        const cachedElements = initializeElements();
        const cachedConnections = initializeConnections();
        const getDiagramFromDatabase = async () => {
            try {
                if (!currentDiagramId) {
                    navigate("/dashboard", { replace: true });
                    return;
                }
                const { data: { session }, error: sessionError } = await getSessionForLoad();
                if (controller.signal.aborted) return;
                if (sessionError) throw sessionError;
                if (!session) {
                    navigate("/auth", { replace: true });
                    return;
                }
                const res = await axios.get(`${import.meta.env.VITE_BACKEND_URL}/diagrams/get/${encodeURIComponent(currentDiagramId)}`, {
                    signal: controller.signal,
                    timeout: diagramRequestTimeout,
                    headers: { Authorization: "Bearer " + session.access_token },
                });
                if (controller.signal.aborted) return;

                const data = res.data && typeof res.data === "object" ? res.data : null;
                if (!data || !["OWNER", "EDIT", "VIEW"].includes(data.accessLevel)) {
                    throw new Error("Unexpected diagram payload");
                }
                const { elements, connections } = readDiagramArrays(data.elements, data.connections);

                setElements((prev: DrawElement[]): DrawElement[] => {
                    const mergedElements = mergeElements(data.accessLevel === "VIEW" ? [] : prev, elements, currentDiagramId);
                    return mergedElements;
                });

                setConnections((prev: Connection[]): Connection[] => {
                    const mergedConnections = mergeConnections(data.accessLevel === "VIEW" ? [] : prev, connections, currentDiagramId);
                    return mergedConnections;
                });

                setAccessLevel(data.accessLevel);
                setDiagramTitle(typeof data.title === "string" ? data.title : null);
            } catch (error) {
                if (controller.signal.aborted) return;
                const status = axios.isAxiosError(error) ? error.response?.status : undefined;
                if (status === 401 || status === 403 || status === 404) {
                    toast.error("You do not have access to this diagram");
                    navigate("/dashboard");
                    return;
                }
                setLoadIssue(cachedElements.length || cachedConnections.length ? "cached" : "unavailable");
            } finally {
                if (!controller.signal.aborted) setLoading(false);
            }
        };

        setAccessLevel(null);
        setLoading(true);
        setLoadIssue(null);
        setElements(cachedElements);
        setConnections(cachedConnections);
        void getDiagramFromDatabase();
        return () => controller.abort();
    }, [currentDiagramId, loadAttempt, navigate]);

    useEffect(() => {
        const trackCursor = (e: MouseEvent) => {
            cursorRef.current = { x: e.clientX, y: e.clientY };
        };

        const handleTouchStart = (e: TouchEvent) => {
            e.preventDefault();
            const touch = e.touches[0];
            const mouseEvent = new MouseEvent("mousedown", {
                clientX: touch.clientX,
                clientY: touch.clientY,
            });
            handleMouseDown(mouseEvent);
        };

        const handleTouchMove = (e: TouchEvent) => {
            e.preventDefault();
            const touch = e.touches[0];
            const mouseEvent = new MouseEvent("mousemove", {
                clientX: touch.clientX,
                clientY: touch.clientY,
            });
            handleMouseMove(mouseEvent);
        };

        const handleTouchEnd = (e: TouchEvent) => {
            e.preventDefault();
            handleMouseUp();
        };

        window.addEventListener('wheel', handleWheel, { passive: false });
        window.addEventListener('keydown', handleKeyDown);
        window.addEventListener('keyup', handleKeyUp);
        window.addEventListener('mousedown', handleMouseDown);
        window.addEventListener('mousemove', handleMouseMove);
        window.addEventListener('mouseup', handleMouseUp);

        window.addEventListener('mousemove', trackCursor);
        window.addEventListener('touchstart', handleTouchStart, { passive: false });
        window.addEventListener('touchmove', handleTouchMove, { passive: false });
        window.addEventListener('touchend', handleTouchEnd);
        window.addEventListener('touchcancel', handleTouchEnd);


        return () => {
            window.removeEventListener('mousemove', trackCursor);
            window.removeEventListener('wheel', handleWheel);
            window.removeEventListener('keydown', handleKeyDown);
            window.removeEventListener('keyup', handleKeyUp);
            window.removeEventListener('mousedown', handleMouseDown);
            window.removeEventListener('mousemove', handleMouseMove);
            window.removeEventListener('mouseup', handleMouseUp);

            window.removeEventListener('touchstart', handleTouchStart);
            window.removeEventListener('touchmove', handleTouchMove);
            window.removeEventListener('touchend', handleTouchEnd);
            window.removeEventListener('touchcancel', handleTouchEnd);

        };
    }, [handleWheel,
        handleKeyDown,
        handleKeyUp,
        handleMouseDown,
        handleMouseMove,
        handleMouseUp,
    ]);

    return (
        loading ? <Loading /> : loadIssue === "unavailable" ? (
            <main className="mx-auto max-w-md p-8">
                <p role="alert">Could not load this diagram. Try again or return to your drawings.</p>
                <button type="button" className="mt-4 underline" onClick={() => setLoadAttempt(value => value + 1)}>Retry</button>
                <button type="button" className="ml-4 underline" onClick={() => navigate("/dashboard")}>Back to drawings</button>
            </main>
        ) :
            <CanvasProvider
                value={{
                    elements,
                    setElements: setElementsWithUndo,
                    tool: activeTool,
                    setActiveTool,
                    selectedElementIds,
                    setSelectedElementIds,
                    scale,
                    setScale,
                    panOffset,
                    setPanOffset,
                    selectionBox,
                    setSelectionBox,
                    onElementComplete: handleElementComplete,
                    onTextEdit: handleTextEdit,
                    hoveredElement,
                    setHoveredElement,
                    arrowStartPoint,
                    setArrowStartPoint,
                    arrowEndPoint,
                    setArrowEndPoint,
                    connections,
                    setConnections: setConnectionsWithUndo,
                    peerConnectionsRef,
                    dataChannelsRef,
                    peerIdRef,
                    lastMousePos,
                    peerColorRef,
                    peerNameRef
                }}
            >
                <div className="relative flex h-screen w-screen flex-col overflow-hidden bg-gray-50 text-neutral-900 dark:bg-neutral-950 dark:text-neutral-100">
                    {loadIssue === "cached" && (
                        <div role="status" className="bg-amber-100 px-4 py-2 text-sm text-amber-950">
                            Showing the local copy while the server is unavailable.
                            <button type="button" className="ml-2 underline" onClick={() => setLoadAttempt(value => value + 1)}>Retry</button>
                        </div>
                    )}
                    <EditorHeader
                        diagramTitle={diagramTitle}
                        saveStatus={saveStatus}
                        saving={savingDiagram}
                        canEdit={canEdit}
                        canShare={accessLevel === "OWNER"}
                        onSave={() => void handleSave()}
                        onRename={(title) => void handleRename(title)}
                        onShare={() => setInviteOpen(true)}
                        inspectorOpen={layout.inspectorOpen}
                        onToggleInspector={() => setLayout(prev => ({ ...prev, inspectorOpen: !prev.inspectorOpen }))}
                        onResetLayout={() => setLayout(resetLayout())}
                        trailing={
                            <ButtonGroup
                                embedded
                                diagramTitle={diagramTitle}
                                inviteOpen={inviteOpen}
                                canEdit={canEdit}
                                canShare={accessLevel === "OWNER"}
                                onInviteOpenChange={setInviteOpen}
                            />
                        }
                    />
                    <div className="flex min-h-0 flex-1">
                        <ActivityBar
                            activePanel={layout.activePanel}
                            assistantOpen={layout.assistantOpen}
                            onSelect={handleRailSelect}
                        />
                        {layout.activePanel === "assistant" && layout.assistantOpen && (
                            <AssistantPanel
                                width={layout.assistantWidth}
                                onWidthChange={(w) => setLayout(prev => ({ ...prev, assistantWidth: clampAssistantWidth(w) }))}
                                onClose={() => setLayout(prev => ({ ...prev, assistantOpen: false, activePanel: null }))}
                                contextRefs={contextRefs}
                                aliveIds={aliveIds}
                                selectionCount={selectedElementIds.length}
                                onAttachSelection={handleAttachSelection}
                                onRemoveRef={(id) => setContextRefs(prev => prev.filter(r => r.entityId !== id))}
                                onFocusRef={handleFocusRef}
                                onHoverRef={handleHoverRef}
                            />
                        )}
                        {(layout.activePanel === "layers" || layout.activePanel === "history" || layout.activePanel === "settings") && (
                            <aside className="flex w-60 shrink-0 flex-col border-r border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-900">
                                <div className="flex h-12 shrink-0 items-center border-b border-neutral-200 px-3 dark:border-neutral-800">
                                    <span className="text-sm font-semibold capitalize text-neutral-900 dark:text-neutral-100">
                                        {layout.activePanel}
                                    </span>
                                    <div className="flex-1" />
                                    <button
                                        type="button"
                                        title="Close panel"
                                        onClick={() => setLayout(prev => ({ ...prev, activePanel: null }))}
                                        className="fd-focus flex h-8 w-8 items-center justify-center rounded-md text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800"
                                    >
                                        ×
                                    </button>
                                </div>
                                {layout.activePanel === "layers" && (
                                    <LayersPanel
                                        elements={elements}
                                        selectedIds={selectedElementIds}
                                        onSelect={(id) => setSelectedElementIds([id])}
                                    />
                                )}
                                {layout.activePanel === "history" && (
                                    <HistoryPanel
                                        undoDepth={undoStack.length}
                                        redoDepth={redoStack.length}
                                        onUndo={handleUndo}
                                        onRedo={handleRedo}
                                    />
                                )}
                                {layout.activePanel === "settings" && (
                                    <SettingsPanel
                                        theme={appearance}
                                        onThemeChange={setAppearance}
                                        onResetLayout={() => setLayout(resetLayout())}
                                    />
                                )}
                            </aside>
                        )}
                        <div className="relative min-w-0 flex-1 bg-white">
                            <Canvas canEdit={canEdit} peerCanEditRef={peerCanEditRef} channelVersion={channelVersion}
                                setPeerElements={setElements} setPeerConnections={setConnections} />
                            <LibraryFlyout
                                open={canEdit && libraryOpen}
                                pinned={layout.libraryPinned}
                                onTogglePin={() => setLayout(prev => ({ ...prev, libraryPinned: !prev.libraryPinned }))}
                                onClose={() => {
                                    setLibraryOpen(false);
                                    setLayout(prev => ({ ...prev, activePanel: prev.activePanel === "components" ? null : prev.activePanel }));
                                }}
                                onPlaced={() => {
                                    if (!layout.libraryPinned) {
                                        setLibraryOpen(false);
                                        setLayout(prev => ({ ...prev, activePanel: prev.activePanel === "components" ? null : prev.activePanel }));
                                    }
                                }}
                            />
                            {canEdit && <Toolbar
                                activeTool={activeTool}
                                setActiveTool={handleSelectTool}
                                panActive={isPanning}
                                onTogglePan={handleTogglePan}
                            />}
                            {canEdit && <CanvasUndoRedo
                                onUndo={handleUndo}
                                onRedo={handleRedo}
                                canUndo={undoStack.length > 0}
                                canRedo={redoStack.length > 0}
                            />}
                            <ZoomPanel />
                        </div>
                        {canEdit && layout.inspectorOpen && selectedElements.length > 0 && (
                            <Inspector
                                selectedElements={selectedElements}
                                onStyleChange={updateStyle}
                                onDelete={deleteSelectedElements}
                                onRoutingChange={updateRouting}
                                onLineStyleChange={updateLineStyle}
                                onStartArrowChange={updateStartArrow}
                                onTextChange={updateText}
                                onPatchGeometry={updateSingleGeometry}
                                onAlign={alignSelection}
                                onDistribute={distributeSelection}
                            />
                        )}
                    </div>
                    {editingText && (
                        <TextEditor
                            {...editingText}
                            onSave={handleTextSave}
                            onCancel={() => setEditingText(null)}
                        />
                    )}
                    {slashPos && (
                        <SlashPicker
                            x={slashPos.x}
                            y={slashPos.y}
                            panOffset={panOffset}
                            scale={scale}
                            onClose={() => setSlashPos(null)}
                        />
                    )}
                </div>
            </CanvasProvider>
    );
}

export default DrawingApp;

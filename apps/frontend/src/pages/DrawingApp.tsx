import { type ApplyResult, type DiagramOperation, type AlignMode, type DistributeMode } from "@flowdraw/core/diagram";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ElementType, ArrowPoint, DrawElement, Point, ElementStyle } from "../types";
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
import { useDiagramContext } from "../contexts/DiagramContext/DiagramContext";
import { useNavigate } from "react-router-dom";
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
import { useDiagramHistory, type EditorBasis } from "../hooks/useDiagramHistory";
import { useAppearance } from "../utils/appearance";
import { workspaceApi, workspaceError } from "../utils/workspaceApi";
import { toast } from "sonner";
import Loading from "./Loading";

function DrawingApp() {

    const { currentDiagramId } = useDiagramContext();
    const navigate = useNavigate();
    useEffect(() => {
        if (!currentDiagramId) navigate("/dashboard", { replace: true });
    }, [currentDiagramId, navigate]);

    const [loadAttempt, setLoadAttempt] = useState(0);
    const { view, preview, dispatch, stepHistory, captureBasis, beginGesture, endGesture, showGesture, showErasure,
        save: saveDiagram, onCursor, exportRecovery, clearRecovery } = useDiagramHistory(currentDiagramId, loadAttempt);
    const elements = useMemo(() => [...view.document?.elements ?? []], [view.document?.elements]);
    const connections = useMemo(() => [...view.document?.connections ?? []], [view.document?.connections]);
    const loading = view.connection === "joining" && !view.document;

    const [libraryOpen, setLibraryOpen] = useState(false);

    // Editor shell state: panel layout persists across reloads; canvas
    // state (zoom, pan, selection, diagram) is untouched by shell changes.
    const [layout, setLayout] = useState(loadLayout);
    const [appearance, setAppearance] = useAppearance();
    const accessLevel = view.role;
    const canEdit = view.connection !== "revoked" && (accessLevel === "OWNER" || accessLevel === "EDIT");
    const [saveStatus, setSaveStatus] = useState<SaveStatus>("idle");
    const [inviteOpen, setInviteOpen] = useState(false);
    // Assistant context + slash picker (Phase C). Refs hold stable entity
    // ids; labels resolve live so aliveness is always current.
    const [contextRefs, setContextRefs] = useState<AssistantContextRef[]>([]);
    const [slashPos, setSlashPos] = useState<{ x: number; y: number } | null>(null);
    const cursorRef = useRef({ x: 0, y: 0 });
    const inspectorBasis = useRef<EditorBasis>(undefined);
    const savingDiagram = saveStatus === "saving";

    const [diagramTitle, setDiagramTitle] = useState<string | null>(null);
    useEffect(() => setDiagramTitle(view.title ?? null), [view.title]);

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
        basis: EditorBasis;
        existing: boolean;
    } | null>(null);

    const applyOperations = useCallback((operations: DiagramOperation[],
        onAccepted?: (result: Extract<ApplyResult, { ok: true }>) => void, basis?: EditorBasis) => {
        if (!canEdit) return false;
        const result = dispatch(operations, basis);
        if (!result) return false;
        if (!result.ok) {
            toast.error(result.errors[0].message);
            return false;
        }
        onAccepted?.(result);
        return true;
    }, [canEdit, dispatch]);
    const handleUndo = useCallback(() => {
        if (!canEdit) return;
        stepHistory("undo");
    }, [canEdit, stepHistory]);
    const handleRedo = useCallback(() => {
        if (!canEdit) return;
        stepHistory("redo");
    }, [canEdit, stepHistory]);

    const {
        selectedElements,
        deleteSelectedElements,
        duplicateSelectedElements,
        updateStyle,
    } = useElementOperations({
        elements,
        applyOperations,
        selectedElementIds,
        setSelectedElementIds,
        connections
    });

    const handleTextEdit = useCallback((element: DrawElement) => {
        setEditingText({
            ...element,
            text: element.text || '',
            basis: captureBasis(),
            existing: elements.some(el => el.id === element.id && !el.isDeleted),
            style: element.style
        });
    }, [captureBasis, elements]);

    const handleTextSave = useCallback((text: string, style: Partial<ElementStyle>) => {
        if (!editingText) return;
        const { id, x, y, width, height, existing, basis } = editingText;
        const appearance = {
            ...(style.fontFamily === undefined ? {} : { fontFamily: style.fontFamily }),
            ...(style.fontSize === undefined ? {} : { fontSize: style.fontSize }),
            ...(style.textAlign === undefined ? {} : { textAlign: style.textAlign }),
        };
        const operations: DiagramOperation[] = existing
            ? [{ kind: "element.rename", id, name: text }, { kind: "element.style", ids: [id], style: appearance }]
            : [{ kind: "primitive.create", id, primitive: { type: "text", bounds: { x, y, width, height }, text },
                style: appearance }];
        if ((!existing && !text.trim()) || applyOperations(operations, undefined, basis)) {
            setEditingText(null);
            setActiveTool('selection');
        }
    }, [applyOperations, editingText]);

    const handleElementComplete = useCallback(() => {
        setActiveTool('selection');
    }, []);

    // Shell: apply theme, persist layout. Canvas state is never touched here.
    useEffect(() => {
        saveLayout(layout);
    }, [layout]);

    const handleSave = useCallback(async () => {
        if (!canEdit || savingDiagram) return false;
        setSaveStatus("saving");
        try {
            const ok = await saveDiagram();
            setSaveStatus(ok ? "saved" : "error");
            if (ok) toast.success("Diagram saved");
            return ok;
        } catch (error) {
            toast.error(workspaceError(error));
            setSaveStatus("error");
            return false;
        }
    }, [saveDiagram, savingDiagram, canEdit]);

    const handleRename = useCallback(async (title: string) => {
        if (!canEdit || !currentDiagramId) return false;
        if (title.trim() === (diagramTitle ?? "")) return true;
        try {
            const updated = await workspaceApi<{ title: string }>(`/diagrams/workspace/${encodeURIComponent(currentDiagramId)}/title`, {
                method: "PATCH", data: { title },
            });
            setDiagramTitle(updated.title);
            return true;
        } catch (error) {
            toast.error(workspaceError(error));
            return false;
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
        if (selectedElementIds.length === 1) applyOperations([{ kind: "connector.presentation", id: selectedElementIds[0], presentation: { routing } }]);
    }, [applyOperations, selectedElementIds]);
    const updateLineStyle = useCallback((lineStyle: 'solid' | 'dashed' | 'dotted') => {
        if (selectedElementIds.length === 1) applyOperations([{ kind: "connector.presentation", id: selectedElementIds[0], presentation: { lineStyle } }]);
    }, [applyOperations, selectedElementIds]);
    const updateStartArrow = useCallback((startArrow: boolean) => {
        if (selectedElementIds.length === 1) applyOperations([{ kind: "connector.presentation", id: selectedElementIds[0], presentation: { startArrow } }]);
    }, [applyOperations, selectedElementIds]);
    const updateInspectorStyle = useCallback((style: Partial<ElementStyle>) => {
        if (inspectorBasis.current) {
            applyOperations([{ kind: "element.style", ids: selectedElementIds, style }], undefined, inspectorBasis.current);
        } else updateStyle(style);
    }, [applyOperations, selectedElementIds, updateStyle]);
    const updateText = useCallback((text: string) => {
        if (selectedElementIds.length === 1) applyOperations([{ kind: "element.rename", id: selectedElementIds[0], name: text }], undefined, inspectorBasis.current);
    }, [applyOperations, selectedElementIds]);
    const updateSingleGeometry = useCallback((bounds: GeometryPatch) => {
        if (selectedElementIds.length === 1) applyOperations([{ kind: "element.bounds", id: selectedElementIds[0], bounds }], undefined, inspectorBasis.current);
    }, [applyOperations, selectedElementIds]);

    const alignSelection = useCallback((mode: AlignMode) => {
        applyOperations([{ kind: "elements.align", ids: selectedElementIds, mode }]);
    }, [applyOperations, selectedElementIds]);

    const distributeSelection = useCallback((mode: DistributeMode) => {
        applyOperations([{ kind: "elements.distribute", ids: selectedElementIds, mode }]);
    }, [applyOperations, selectedElementIds]);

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
                applyOperations([{ kind: "elements.translate", ids: selectedElementIds, delta }]);
            }
        }
        if (e.key === ' ' && !isPanning) {
            setIsPanning(true);
            document.body.style.cursor = 'grab';
        }
    }, [canEdit, deleteSelectedElements, duplicateSelectedElements, elements, handleUndo, handleRedo, isPanning, selectedElementIds, applyOperations, slashPos]);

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
        loading ? <Loading /> : (view.connection === "revoked" || !view.document) ? (
            <main className="mx-auto max-w-md p-8">
                <p role="alert">{view.issue ?? "Could not load this diagram. Try again or return to your drawings."}</p>
                <button type="button" className="mt-4 underline" onClick={() => setLoadAttempt(value => value + 1)}>Retry</button>
                <button type="button" className="ml-4 underline" onClick={() => navigate("/dashboard")}>Back to drawings</button>
            </main>
        ) :
            <CanvasProvider
                value={{
                    elements: preview ? [...preview.elements] : elements,
                    applyOperations,
                    beginGesture,
                    endGesture,
                    showGesture,
                    showErasure,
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
                    connections: preview ? [...preview.connections] : connections,
                }}
            >
                <div className="relative flex h-screen w-screen flex-col overflow-hidden bg-gray-50 text-neutral-900 dark:bg-neutral-950 dark:text-neutral-100">
                    {(view.issue || view.connection !== "ready" || view.held > 0) && (
                        <div role="status" className="bg-amber-100 px-4 py-2 text-sm text-amber-950">
                            {view.issue ?? (view.connection === "ready" ? "Some edits need review." : "Offline. Edits stay in this browser until synchronization resumes.")}
                            <button type="button" className="ml-2 underline" onClick={exportRecovery}>Export recovery</button>
                            {view.connection === "ready" && (view.held > 0 || view.issue) &&
                                <button type="button" className="ml-2 underline" onClick={() => { if (!view.held || window.confirm("Discard the locally held edits? Export a recovery copy first if needed.")) clearRecovery(); }}>Dismiss recovery</button>}
                        </div>
                    )}
                    <EditorHeader
                        diagramTitle={diagramTitle}
                        saveStatus={savingDiagram || saveStatus === "error" ? saveStatus : view.pending ? "syncing" : view.dirty ? "dirty" : "saved"}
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
                            <>
                                <div aria-label="Online collaborators" className="hidden items-center gap-1 sm:flex">
                                    {view.peers.map(peer => (
                                        <span key={peer.id} title={peer.name} className="rounded-full border px-2 py-1 text-xs"
                                            style={{ borderColor: peer.color }}>
                                            {peer.name.slice(0, 24)}
                                        </span>
                                    ))}
                                </div>
                                <ButtonGroup
                                    embedded
                                    diagramTitle={diagramTitle}
                                    inviteOpen={inviteOpen}
                                    canEdit={canEdit}
                                    canShare={accessLevel === "OWNER"}
                                    onSave={handleSave}
                                    onRename={handleRename}
                                    saving={savingDiagram}
                                    onInviteOpenChange={setInviteOpen}
                                />
                            </>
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
                                        undoDepth={view.undo}
                                        redoDepth={view.redo}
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
                            <Canvas canEdit={canEdit} isPanning={isPanning} peers={view.peers} onCursor={onCursor} committed={{ elements, connections }} />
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
                                canUndo={view.undo > 0}
                                canRedo={view.redo > 0}
                            />}
                            <ZoomPanel />
                        </div>
                        {canEdit && layout.inspectorOpen && selectedElements.length > 0 && (
                            <Inspector
                                onDraftStart={() => { inspectorBasis.current = captureBasis(); }}
                                onDraftEnd={() => { inspectorBasis.current = undefined; }}
                                selectedElements={selectedElements}
                                onStyleChange={updateInspectorStyle}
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

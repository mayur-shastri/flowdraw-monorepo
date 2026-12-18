import { Redo2, Undo2 } from "lucide-react";

interface CanvasUndoRedoProps {
  onUndo: () => void;
  onRedo: () => void;
  canUndo: boolean;
  canRedo: boolean;
}

/** Undo/redo anchored to the canvas bottom-left, clear of side panels. */
export function CanvasUndoRedo({ onUndo, onRedo, canUndo, canRedo }: CanvasUndoRedoProps) {
  const buttonClass =
    "fd-focus flex h-8 w-8 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 disabled:opacity-35 dark:text-slate-400 dark:hover:bg-slate-800";
  return (
    <div className="absolute bottom-3 left-3 z-20 flex items-center gap-0.5 rounded-xl border border-slate-200 bg-white/95 p-1 shadow-md backdrop-blur dark:border-slate-700 dark:bg-slate-900/95">
      <button type="button" className={buttonClass} onClick={onUndo} disabled={!canUndo} title="Undo (Ctrl+Z)" aria-label="Undo">
        <Undo2 size={17} />
      </button>
      <button type="button" className={buttonClass} onClick={onRedo} disabled={!canRedo} title="Redo (Ctrl+Shift+Z)" aria-label="Redo">
        <Redo2 size={17} />
      </button>
    </div>
  );
}

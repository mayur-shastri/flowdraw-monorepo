import { useEffect, useRef } from "react";
import { Pin, PinOff, X } from "lucide-react";
import ComponentLibrary from "../ComponentLibrary";

interface LibraryFlyoutProps {
  open: boolean;
  pinned: boolean;
  onTogglePin: () => void;
  onClose: () => void;
  /** Dismiss after a click-to-place when unpinned. */
  onPlaced: () => void;
}

/**
 * Component library as a temporary overlay on the canvas's left edge.
 * The assistant and canvas state are untouched; Escape or an outside click
 * dismisses it unless pinned. Pin keeps it open for repeated placements.
 */
export function LibraryFlyout({ open, pinned, onTogglePin, onClose, onPlaced }: LibraryFlyoutProps) {
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    const onPointerDown = (e: PointerEvent) => {
      if (!pinned && ref.current && !ref.current.contains(e.target as Node)) {
        onClose();
      }
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [open, pinned, onClose]);

  if (!open) return null;

  return (
    <div
      ref={ref}
      role="dialog"
      aria-label="Component library"
      className="absolute bottom-3 left-3 top-14 z-30 flex w-80 flex-col overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-xl dark:border-neutral-700 dark:bg-neutral-900"
    >
      <div className="flex h-11 shrink-0 items-center gap-1 border-b border-neutral-100 px-2 dark:border-neutral-800">
        <span className="px-1 text-[13px] font-semibold text-neutral-700 dark:text-neutral-200">
          Components
        </span>
        <div className="flex-1" />
        <button
          type="button"
          title={pinned ? "Unpin library" : "Pin library open"}
          aria-pressed={pinned}
          onClick={onTogglePin}
          className="fd-focus flex h-8 w-8 items-center justify-center rounded-md text-neutral-400 hover:bg-neutral-100 hover:text-neutral-600 dark:hover:bg-neutral-800"
        >
          {pinned ? <PinOff className="h-4 w-4" /> : <Pin className="h-4 w-4" />}
        </button>
        <button
          type="button"
          title="Close library (Esc)"
          onClick={onClose}
          className="fd-focus flex h-8 w-8 items-center justify-center rounded-md text-neutral-400 hover:bg-neutral-100 hover:text-neutral-600 dark:hover:bg-neutral-800"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="min-h-0 flex-1">
        <ComponentLibrary bare onPlaced={onPlaced} />
      </div>
    </div>
  );
}

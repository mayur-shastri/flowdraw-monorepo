import { Redo2, Square, Undo2 } from "lucide-react";
import type { DrawElement } from "../../types";
import type { ThemeMode } from "../../editor/layout";

/* ---------- Layers ---------- */

interface LayersPanelProps {
  elements: DrawElement[];
  selectedIds: string[];
  onSelect: (id: string) => void;
}

function elementLabel(el: DrawElement): string {
  if (el.text && el.text.trim()) return el.text.trim().split("\n")[0];
  if (el.type === "icon") return el.icon;
  return el.type;
}

export function LayersPanel({ elements, selectedIds, onSelect }: LayersPanelProps) {
  const visible = elements.filter((el) => !el.isDeleted);
  return (
    <div className="fd-scroll flex-1 overflow-y-auto p-2">
      {visible.length === 0 && (
        <p className="px-2 py-6 text-center text-xs text-neutral-400">
          Nothing on the canvas yet.
        </p>
      )}
      {visible.map((el) => {
        const selected = selectedIds.includes(el.id);
        return (
          <button
            key={el.id}
            type="button"
            onClick={() => onSelect(el.id)}
            aria-pressed={selected}
            className={[
              "fd-focus mb-0.5 flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px]",
              selected
                ? "bg-neutral-100 text-indigo-700 dark:bg-neutral-800 dark:text-indigo-300"
                : "text-neutral-600 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800",
            ].join(" ")}
          >
            <Square className="h-3.5 w-3.5 shrink-0 opacity-60" />
            <span className="fd-ellipsis">{elementLabel(el)}</span>
          </button>
        );
      })}
    </div>
  );
}

/* ---------- History ---------- */

interface HistoryPanelProps {
  undoDepth: number;
  redoDepth: number;
  onUndo: () => void;
  onRedo: () => void;
}

export function HistoryPanel({ undoDepth, redoDepth, onUndo, onRedo }: HistoryPanelProps) {
  return (
    <div className="flex-1 p-3">
      <div className="flex gap-2">
        <button
          type="button"
          onClick={onUndo}
          disabled={undoDepth === 0}
          className="fd-focus inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-md border border-neutral-200 text-[13px] text-neutral-600 hover:bg-neutral-50 disabled:opacity-40 dark:border-neutral-700 dark:text-neutral-300 dark:hover:bg-neutral-800"
        >
          <Undo2 className="h-4 w-4" /> Undo
        </button>
        <button
          type="button"
          onClick={onRedo}
          disabled={redoDepth === 0}
          className="fd-focus inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-md border border-neutral-200 text-[13px] text-neutral-600 hover:bg-neutral-50 disabled:opacity-40 dark:border-neutral-700 dark:text-neutral-300 dark:hover:bg-neutral-800"
        >
          <Redo2 className="h-4 w-4" /> Redo
        </button>
      </div>
      <p className="mt-3 text-xs text-neutral-400">
        {undoDepth} step{undoDepth === 1 ? "" : "s"} available
        {redoDepth > 0 && ` · ${redoDepth} to redo`}.
      </p>
    </div>
  );
}

/* ---------- Settings ---------- */

interface SettingsPanelProps {
  theme: ThemeMode | "system";
  onThemeChange: (theme: ThemeMode | "system") => void;
  onResetLayout: () => void;
}

export function SettingsPanel({ theme, onThemeChange, onResetLayout }: SettingsPanelProps) {
  return (
    <div className="flex-1 space-y-4 p-3">
      <div>
        <p className="mb-1.5 text-xs font-medium text-neutral-500 dark:text-neutral-400">
          Appearance
        </p>
        <div className="grid grid-cols-3 gap-1 rounded-lg border border-neutral-200 p-1 dark:border-neutral-700">
          {(["system", "light", "dark"] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => onThemeChange(mode)}
              aria-pressed={theme === mode}
              className={[
                "fd-focus h-8 rounded-md text-[13px] capitalize",
                theme === mode
                  ? "bg-[var(--action)] text-[var(--on-action)]"
                  : "text-neutral-500 hover:bg-neutral-100 dark:text-neutral-400 dark:hover:bg-neutral-800",
              ].join(" ")}
            >
              {mode}
            </button>
          ))}
        </div>
      </div>
      <button
        type="button"
        onClick={onResetLayout}
        className="fd-focus h-8 w-full rounded-md border border-neutral-200 text-[13px] text-neutral-600 hover:bg-neutral-50 dark:border-neutral-700 dark:text-neutral-300 dark:hover:bg-neutral-800"
      >
        Reset panel layout
      </button>
    </div>
  );
}

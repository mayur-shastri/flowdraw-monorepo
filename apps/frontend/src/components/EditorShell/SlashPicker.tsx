import { useEffect, useMemo, useRef, useState } from "react";
import { dispatchPlaceIcon, readRecentIcons } from "../ComponentLibrary";
import { getTechIcon, searchTechIcons } from "../../icons/techIcons";

interface SlashPickerProps {
  /** Cursor position in client pixels. */
  x: number;
  y: number;
  panOffset: { x: number; y: number };
  scale: number;
  onClose: () => void;
}

const MAX_RESULTS = 8;

/** Keyboard-driven component insertion (`/` with the canvas focused). */
export function SlashPicker({ x, y, panOffset, scale, onClose }: SlashPickerProps) {
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const results = useMemo(() => {
    const q = query.trim();
    if (q === "") return readRecentIcons().map(getTechIcon).filter(Boolean);
    return searchTechIcons(q).slice(0, MAX_RESULTS);
  }, [query]);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  const place = (iconId: string) => {
    const canvas = document.getElementById("flowdraw-canvas");
    const rect = canvas?.getBoundingClientRect();
    // Screen -> world using the same transform as the canvas mouse handler.
    const world = rect
      ? {
          x: (x - rect.left - panOffset.x) / scale,
          y: (y - rect.top - panOffset.y) / scale,
        }
      : undefined;
    dispatchPlaceIcon(iconId, world);
    onClose();
  };

  const left = Math.max(8, Math.min(x, window.innerWidth - 300));
  const top = Math.max(8, Math.min(y + 8, window.innerHeight - 320));

  return (
    <div
      role="dialog"
      aria-label="Insert component"
      className="fixed z-50 w-72 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl dark:border-slate-700 dark:bg-slate-900"
      style={{ left, top }}
    >
      <input
        ref={inputRef}
        value={query}
        onChange={(e) => setQuery(e.target.value.replace(/^\//, ""))}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setActiveIndex((i) => Math.min(i + 1, results.length - 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActiveIndex((i) => Math.max(i - 1, 0));
          } else if (e.key === "Enter") {
            e.preventDefault();
            const def = results[activeIndex];
            if (def) place(def.id);
          } else if (e.key === "Escape") {
            e.preventDefault();
            onClose();
          }
        }}
        placeholder="Type a component…"
        aria-label="Component search"
        className="fd-focus w-full border-b border-slate-100 bg-transparent px-3 py-2 text-[13px] text-slate-800 outline-none placeholder:text-slate-400 dark:border-slate-800 dark:text-slate-100"
      />
      <div className="fd-scroll max-h-64 overflow-y-auto p-1">
        {results.length === 0 && (
          <p className="px-3 py-4 text-center text-xs text-slate-400">
            {query.trim() === "" ? "No recent components." : `No match for “${query}”.`}
          </p>
        )}
        {results.map((def, i) =>
          def ? (
            <button
              key={def.id}
              type="button"
              onMouseEnter={() => setActiveIndex(i)}
              onClick={() => place(def.id)}
              aria-selected={i === activeIndex}
              className={[
                "fd-focus flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left",
                i === activeIndex ? "bg-indigo-50 dark:bg-indigo-950" : "",
              ].join(" ")}
            >
              <span
                className="block h-6 w-6 shrink-0 [&>svg]:h-full [&>svg]:w-full"
                style={{ color: def.brandColor ?? "#334155" }}
                dangerouslySetInnerHTML={{ __html: def.svg }}
              />
              <span className="min-w-0">
                <span className="fd-ellipsis block text-[13px] text-slate-700 dark:text-slate-200">
                  {def.name}
                </span>
                <span className="fd-ellipsis block text-[11px] capitalize text-slate-400">
                  {def.category}
                </span>
              </span>
            </button>
          ) : null
        )}
      </div>
      <p className="border-t border-slate-100 px-3 py-1.5 text-[11px] text-slate-400 dark:border-slate-800">
        ↑↓ navigate · Enter place at cursor · Esc dismiss
      </p>
    </div>
  );
}

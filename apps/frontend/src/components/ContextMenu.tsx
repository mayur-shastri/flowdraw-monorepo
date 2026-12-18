import { useEffect, useRef } from "react";

export interface ContextMenuItem {
  label: string;
  hint?: string;
  danger?: boolean;
  disabled?: boolean;
  action?: () => void;
}

/** Divider entry. */
export const MENU_DIVIDER = { label: "---" } as ContextMenuItem;

interface ContextMenuProps {
  x: number;
  y: number;
  items: ContextMenuItem[];
  onClose: () => void;
}

/** Compact right-click menu. Closes on click-away, Escape, or scroll. */
export default function ContextMenu({ x, y, items, onClose }: ContextMenuProps) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    window.addEventListener("wheel", onClose, { passive: true });
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("wheel", onClose);
    };
  }, [onClose]);

  return (
    <div
      ref={ref}
      className="fixed z-[200] min-w-52 overflow-hidden rounded-lg border border-slate-200 bg-white py-1 shadow-lg"
      style={{ left: Math.min(x, window.innerWidth - 230), top: Math.min(y, window.innerHeight - items.length * 32 - 16) }}
      role="menu"
    >
      {items.map((item, i) =>
        item.label === "---" ? (
          <div key={i} className="my-1 h-px bg-slate-100" />
        ) : (
          <button
            key={i}
            type="button"
            role="menuitem"
            disabled={item.disabled}
            onClick={() => {
              item.action?.();
              onClose();
            }}
            className={`flex w-full items-center justify-between px-3 py-1.5 text-left text-xs ${
              item.danger
                ? "text-red-600 hover:bg-red-50"
                : "text-slate-700 hover:bg-slate-100"
            } disabled:opacity-40`}
          >
            <span>{item.label}</span>
            {item.hint && <span className="ml-6 text-[11px] text-slate-400">{item.hint}</span>}
          </button>
        )
      )}
    </div>
  );
}

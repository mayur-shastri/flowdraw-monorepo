import { useEffect, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  Loader2,
  LogOut,
  PanelRight,
  Share2,
} from "lucide-react";
import { useAuthContext } from "../../contexts/AuthContext/AuthContext";

export type SaveStatus = "idle" | "saving" | "saved" | "error";

interface EditorHeaderProps {
  /** Extra actions rendered at the right edge (e.g. overflow menu). */
  trailing?: React.ReactNode;
  diagramTitle: string | null;
  saveStatus: SaveStatus;
  saving: boolean;
  canEdit: boolean;
  canShare: boolean;
  onSave: () => void;
  onRename: (title: string) => void;
  onShare: () => void;
  inspectorOpen: boolean;
  onToggleInspector: () => void;
  onResetLayout: () => void;
}

function statusLabel(status: SaveStatus): string {
  switch (status) {
    case "saving":
      return "Saving…";
    case "saved":
      return "Saved";
    case "error":
      return "Save failed";
    default:
      return "";
  }
}

/** Persistent top header: identity, title + real save state, share. */
export function EditorHeader({
  trailing,
  diagramTitle,
  saveStatus,
  saving,
  canEdit,
  canShare,
  onSave,
  onRename,
  onShare,
  inspectorOpen,
  onToggleInspector,
  onResetLayout,
}: EditorHeaderProps) {
  const { user, handleSignOut } = useAuthContext();
  const [menuOpen, setMenuOpen] = useState(false);
  const [editingTitle, setEditingTitle] = useState(false);
  const [draftTitle, setDraftTitle] = useState(diagramTitle ?? "");
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (menuRef.current?.contains(e.target as Node)) return;
      setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  const initial = (user?.email?.[0] ?? "F").toUpperCase();

  return (
    <header
      className="flex h-[52px] shrink-0 items-center gap-3 border-b border-slate-200 bg-white px-3 dark:border-slate-800 dark:bg-slate-900"
      style={{ height: "var(--fd-header-h)" }}
    >
      {/* Left: product + breadcrumb */}
      <div className="flex min-w-0 items-center gap-2">
        <div
          className="flex h-7 w-7 items-center justify-center rounded-md text-white"
          style={{ background: "var(--fd-accent)" }}
          aria-hidden
        >
          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="currentColor">
            <path d="M4 4h7v7H4zM13 4h7v4h-7zM13 11h7v9h-7zM4 14h7v6H4z" />
          </svg>
        </div>
        <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          FlowDraw
        </span>
        <span className="hidden text-sm text-slate-300 sm:inline dark:text-slate-700">
          /
        </span>
        {editingTitle ? (
          <input
            autoFocus
            value={draftTitle}
            onChange={(e) => setDraftTitle(e.target.value)}
            onBlur={() => setEditingTitle(false)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                setEditingTitle(false);
                onRename(draftTitle);
              }
              if (e.key === "Escape") {
                setEditingTitle(false);
                setDraftTitle(diagramTitle ?? "");
              }
            }}
            aria-label="Diagram name"
            className="fd-focus hidden h-7 w-56 rounded-md border border-indigo-500 bg-white px-2 text-sm text-slate-800 sm:inline dark:bg-slate-900 dark:text-slate-100"
          />
        ) : (
          <button
            type="button"
            title="Rename diagram"
            disabled={!canEdit}
            onClick={() => {
              setDraftTitle(diagramTitle ?? "");
              setEditingTitle(true);
            }}
            className="fd-focus fd-ellipsis hidden max-w-56 rounded px-1 text-sm text-slate-500 hover:bg-slate-100 sm:inline dark:text-slate-400 dark:hover:bg-slate-800"
          >
            {diagramTitle ?? "Untitled diagram"}
          </button>
        )}
        {statusLabel(saveStatus) && (
          <span className="hidden items-center gap-1 text-xs text-slate-400 md:inline-flex dark:text-slate-500">
            {saveStatus === "saving" ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : saveStatus === "saved" ? (
              <Check className="h-3 w-3" />
            ) : null}
            {statusLabel(saveStatus)}
          </span>
        )}
      </div>

      <div className="flex-1" />

      {/* Right: presence, share, overflow */}
      <div className="flex items-center gap-1.5">
        {trailing}
        <span
          className="flex h-7 w-7 items-center justify-center rounded-full bg-slate-200 text-xs font-semibold text-slate-600 dark:bg-slate-700 dark:text-slate-200"
          title={user?.email ?? "Signed in"}
        >
          {initial}
        </span>
        <button
          type="button"
          onClick={onShare}
          disabled={!canShare}
          className="fd-focus inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-sm font-medium text-white"
          style={{ background: "var(--fd-accent)" }}
        >
          <Share2 className="h-4 w-4" />
          Share
        </button>
        <div className="relative" ref={menuRef}>
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            aria-label="Editor options"
            className="fd-focus inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
          >
            <ChevronDown className="h-4 w-4" />
          </button>
          {menuOpen && (
            <div
              role="menu"
              className="absolute right-0 z-50 mt-1 w-52 rounded-lg border border-slate-200 bg-white p-1 shadow-lg dark:border-slate-700 dark:bg-slate-900"
            >
              <button
                role="menuitem"
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onSave();
                }}
                disabled={saving || !canEdit}
                className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                Save diagram
              </button>
              <button
                role="menuitem"
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onToggleInspector();
                }}
                className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <PanelRight className="h-4 w-4" />
                {inspectorOpen ? "Hide inspector" : "Show inspector"}
              </button>
              <button
                role="menuitem"
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onResetLayout();
                }}
                className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                Reset layout
              </button>
              <div className="my-1 h-px bg-slate-100 dark:bg-slate-800" />
              <button
                role="menuitem"
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  void handleSignOut();
                }}
                className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <LogOut className="h-4 w-4" />
                Sign out
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}

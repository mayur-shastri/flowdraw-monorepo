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
import Brand from "../Brand";

export type SaveStatus = "idle" | "dirty" | "syncing" | "saving" | "saved" | "error";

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
    case "syncing": return "Syncing changes";
    case "dirty": return "Unsaved changes";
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
      className="flex h-[52px] shrink-0 items-center gap-3 border-b border-neutral-200 bg-white px-3 dark:border-neutral-800 dark:bg-neutral-900"
      style={{ height: "var(--fd-header-h)" }}
    >
      {/* Left: product + breadcrumb */}
      <div className="flex min-w-0 items-center gap-2">
        <Brand to="/dashboard" label="Return to FlowDraw workspace" />
        <span className="hidden text-sm text-neutral-300 sm:inline dark:text-neutral-700">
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
            className="fd-focus hidden h-7 w-56 rounded-md border border-indigo-500 bg-white px-2 text-sm text-neutral-800 sm:inline dark:bg-neutral-900 dark:text-neutral-100"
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
            className="fd-focus fd-ellipsis hidden max-w-56 rounded px-1 text-sm text-neutral-500 hover:bg-neutral-100 sm:inline dark:text-neutral-400 dark:hover:bg-neutral-800"
          >
            {diagramTitle ?? "Untitled diagram"}
          </button>
        )}
        {statusLabel(saveStatus) && (
          <span className="hidden items-center gap-1 text-xs text-neutral-400 md:inline-flex dark:text-neutral-500">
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
          className="flex h-7 w-7 items-center justify-center rounded-full bg-neutral-200 text-xs font-semibold text-neutral-600 dark:bg-neutral-700 dark:text-neutral-200"
          title={user?.email ?? "Signed in"}
        >
          {initial}
        </span>
        <button
          type="button"
          onClick={onShare}
          disabled={!canShare}
          className="fd-focus fd-button fd-primary disabled:cursor-not-allowed disabled:opacity-50"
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
            className="fd-focus inline-flex h-8 w-8 items-center justify-center rounded-md text-neutral-500 hover:bg-neutral-100 dark:text-neutral-400 dark:hover:bg-neutral-800"
          >
            <ChevronDown className="h-4 w-4" />
          </button>
          {menuOpen && (
            <div
              role="menu"
              className="absolute right-0 z-50 mt-1 w-52 rounded-lg border border-neutral-200 bg-white p-1 shadow-lg dark:border-neutral-700 dark:bg-neutral-900"
            >
              <button
                role="menuitem"
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onSave();
                }}
                disabled={saving || !canEdit}
                className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm text-neutral-700 hover:bg-neutral-100 disabled:opacity-50 dark:text-neutral-200 dark:hover:bg-neutral-800"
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
                className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm text-neutral-700 hover:bg-neutral-100 dark:text-neutral-200 dark:hover:bg-neutral-800"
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
                className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm text-neutral-700 hover:bg-neutral-100 dark:text-neutral-200 dark:hover:bg-neutral-800"
              >
                Reset layout
              </button>
              <div className="my-1 h-px bg-neutral-100 dark:bg-neutral-800" />
              <button
                role="menuitem"
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  void handleSignOut();
                }}
                className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm text-neutral-700 hover:bg-neutral-100 dark:text-neutral-200 dark:hover:bg-neutral-800"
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

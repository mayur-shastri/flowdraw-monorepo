import { decodeDiagram, encodeElement } from "@flowdraw/core/diagram";
import React, { useEffect, useRef, useState, useCallback } from "react";
import { Download, FileJson, FileUp, ImageDown, MoreVertical, Save as SaveIcon, UserPlus, X } from "lucide-react";
import { useDiagramContext } from "../../../contexts/DiagramContext/DiagramContext";
import { useCanvasContext } from "../../../contexts/CanvasContext/CanvasContext";
import { supabase } from "../../../utils/supabaseClient";
import { toast } from "sonner";
import axios from "axios";
import GradientButton from "../../Buttons/GradientButton";
import { exportDiagramSvg } from "../../../utils/exportSvg";
import { remapImportIds } from "../../../utils/diagramOps";
import { generateId } from "../../../utils/helpers";
import { useDiagramSave } from "../../../hooks/useDiagramSave";

const accessLevels = [
  { value: "VIEW", label: "Viewer" },
  { value: "EDIT", label: "Editor" },
];

type ButtonGroupProps = {
    diagramTitle : string | null;
    /** Static in-header rendering instead of the floating trigger. */
    embedded?: boolean;
    /** Controlled invite modal (lets the header Share button open it). */
    inviteOpen?: boolean;
    canEdit: boolean;
    canShare: boolean;
    onInviteOpenChange?: (open: boolean) => void;
};

const ButtonGroup: React.FC<ButtonGroupProps> = ({
  diagramTitle,
  embedded = false,
  inviteOpen: controlledInviteOpen,
  onInviteOpenChange,
  canEdit,
  canShare,
}) => {
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const [menuOpen, setMenuOpen] = useState(false);

  // Invite modal state/logic (controlled from the shell when provided)
  const [internalInviteOpen, setInternalInviteOpen] = useState(false);
  const showInvite = controlledInviteOpen ?? internalInviteOpen;
  const setShowInvite = onInviteOpenChange ?? setInternalInviteOpen;
  const [email, setEmail] = useState("");
  const [access, setAccess] = useState("VIEW");
  const [sendingInvite, setSendingInvite] = useState(false);

  // Save modal state/logic
  const [showSave, setShowSave] = useState(false);
  const [newTitle, setNewTitle] = useState(diagramTitle ?? "");
  const { save, saving } = useDiagramSave();

  const { currentDiagramId } = useDiagramContext();
  const { elements, connections, setElements, setConnections, setSelectedElementIds } =
    useCanvasContext();
  const fileRef = useRef<HTMLInputElement | null>(null);

  const download = (filename: string, content: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const slug = (diagramTitle ?? "diagram").replace(/[^\w-]+/g, "-").toLowerCase();

  const exportSvgFile = () => {
    const svg = exportDiagramSvg(elements, connections);
    download(`${slug}.svg`, svg, "image/svg+xml");
    toast.success("SVG exported");
  };

  const exportPngFile = () => {
    const canvas = document.getElementById("flowdraw-canvas") as HTMLCanvasElement | null;
    if (!canvas) {
      toast.error("Canvas not found");
      return;
    }
    // Transparent background, like the canvas itself.
    const a = document.createElement("a");
    a.href = canvas.toDataURL("image/png");
    a.download = `${slug}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    toast.success("PNG exported");
  };

  const exportJsonFile = () => {
    const payload = {
      app: "flowdraw",
      version: 1,
      exportedAt: new Date().toISOString(),
      title: diagramTitle ?? "Untitled",
      elements: elements.filter((el) => !el.isDeleted).map(encodeElement),
      connections: connections.filter((c) => !c.isDeleted),
    };
    download(`${slug}.flowdraw.json`, JSON.stringify(payload, null, 2), "application/json");
    toast.success("JSON exported");
  };

  const importJsonFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        if (!Array.isArray(parsed) && !Array.isArray(parsed?.elements)) throw new Error("Invalid diagram file");
        const { document, diagnostics } = decodeDiagram(parsed);
        if (diagnostics.length || document.elements.some(element => element.type === "opaque")) {
          toast.error("This file contains unsupported records. Open it in a compatible FlowDraw version to preserve them.");
          return;
        }
        const result = remapImportIds([...document.elements], [...document.connections], generateId);
        setElements((prev) => [...prev, ...result.elements]);
        setConnections((prev) => [...prev, ...result.connections]);
        setSelectedElementIds(result.elements.map((el) => el.id));
        toast.success(
          `Imported ${result.imported} elements` +
            (result.skipped > 0 ? `, skipped ${result.skipped} unknown` : "")
        );
      } catch {
        toast.error("Could not import that file");
      }
    };
    reader.readAsText(file);
  };

  const closeMenu = () => setMenuOpen(false);
  const toggleMenu = () => setMenuOpen((v) => !v);

  // Close on click outside / ESC
  useEffect(() => {
    if (!menuOpen) return;

    function onDocClick(e: MouseEvent) {
      const t = e.target as Node;
      if (menuRef.current?.contains(t) || triggerRef.current?.contains(t)) return;
      closeMenu();
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        closeMenu();
        triggerRef.current?.focus();
      }
    }

    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  // Save logic lives in useDiagramSave so the header shares one code path.
  const doSave = useCallback(async () => {
    if (!canEdit) return;
    const ok = await save(newTitle);
    if (ok) {
      setShowSave(false);
      setNewTitle("");
    }
  }, [save, newTitle, canEdit]);

  // Invite logic
  const handleInviteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canShare) return;
    setSendingInvite(true);
    try {
      const {
        data: { session },
        error: sessionError,
      } = await supabase.auth.getSession();
      if (sessionError || !session) {
        toast.error(sessionError?.message || "User not authenticated");
        setSendingInvite(false);
        return;
      }
      await axios.post(`${import.meta.env.VITE_BACKEND_URL}/invitations/invite`, {
        diagramId: currentDiagramId,
        email,
        access,
      }, {
        headers: { Authorization: `Bearer ${session.access_token}` },
      });

      toast.success("Invitation sent!");
      setShowInvite(false);
      setEmail("");
      setAccess("VIEW");
    } catch (err) {
      const data = axios.isAxiosError<{ error?: string; message?: string }>(err) ? err.response?.data : undefined;
      toast.error(data?.error || data?.message || "Failed to send invite");
    } finally {
      setSendingInvite(false);
    }
  };

  return (
    <div className={embedded ? "relative" : "fixed top-4 right-4 z-40"}>
      {/* Trigger */}
      <button
        ref={triggerRef}
        onClick={toggleMenu}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        className={[
          "inline-flex items-center justify-center",
          embedded
            ? "rounded-md px-2 py-2 text-neutral-500 hover:bg-neutral-100 dark:text-neutral-400 dark:hover:bg-neutral-800"
            : "rounded-md border border-[var(--line)] bg-[var(--surface)] px-3 py-2",
          "hover:shadow transition",
          "focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-2",
        ].join(" ")}
        title="Actions"
      >
        <MoreVertical className="h-5 w-5" />
        <span className="sr-only">Open actions menu</span>
      </button>

      {/* Dropdown panel */}
      {menuOpen && (
        <div
          ref={menuRef}
          role="menu"
          aria-label="Canvas actions"
          className={[
            "absolute right-0 mt-2 w-56 origin-top-right z-50",
            "rounded-lg border border-neutral-200 bg-white p-1 shadow-lg dark:border-neutral-700 dark:bg-neutral-900",
          ].join(" ")}
        >
          <button
            role="menuitem"
            disabled={!canShare}
            onClick={() => {
              closeMenu();
              setShowInvite(true);
            }}
            className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm text-neutral-700 hover:bg-neutral-50 dark:text-neutral-200 dark:hover:bg-neutral-800"
          >
            <UserPlus className="h-4 w-4" />
            Invite collaboratorsâ€¦
          </button>

          <button
            role="menuitem"
            disabled={!canEdit}
            onClick={() => {
              closeMenu();
              // Pre-fill the title field with the current diagram title
              setNewTitle(diagramTitle ?? "");           // <-- CHANGED: prefill
              setShowSave(true);
            }}
            className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm text-neutral-700 hover:bg-neutral-50 dark:text-neutral-200 dark:hover:bg-neutral-800"
          >
            <SaveIcon className="h-4 w-4" />
            Save diagram
          </button>

          <div className="my-1 h-px bg-neutral-100" />

          <button
            role="menuitem"
            onClick={() => {
              closeMenu();
              exportSvgFile();
            }}
            className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm text-neutral-700 hover:bg-neutral-50 dark:text-neutral-200 dark:hover:bg-neutral-800"
          >
            <Download className="h-4 w-4" />
            Export SVG
          </button>

          <button
            role="menuitem"
            onClick={() => {
              closeMenu();
              exportPngFile();
            }}
            className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm text-neutral-700 hover:bg-neutral-50 dark:text-neutral-200 dark:hover:bg-neutral-800"
          >
            <ImageDown className="h-4 w-4" />
            Export PNG
          </button>

          <button
            role="menuitem"
            onClick={() => {
              closeMenu();
              exportJsonFile();
            }}
            className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm text-neutral-700 hover:bg-neutral-50 dark:text-neutral-200 dark:hover:bg-neutral-800"
          >
            <FileJson className="h-4 w-4" />
            Export JSON
          </button>

          <button
            role="menuitem"
            onClick={() => {
              closeMenu();
              if (canEdit) fileRef.current?.click();
            }}
            className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm text-neutral-700 hover:bg-neutral-50 dark:text-neutral-200 dark:hover:bg-neutral-800"
          >
            <FileUp className="h-4 w-4" />
            Import JSONâ€¦
          </button>

          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) importJsonFile(file);
            }}
          />
        </div>
      )}

      {/* Invite modal */}
      {showInvite && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/30">
          <div role="dialog" aria-modal="true" aria-labelledby="invite-dialog-title" className="bg-[var(--surface)] text-[var(--ink)] rounded-lg border border-[var(--line)] p-5 w-[calc(100%-24px)] max-w-sm relative">
            <button
              className="absolute top-2 right-2 text-neutral-400 hover:text-neutral-700"
              onClick={() => setShowInvite(false)}
              title="Close"
            >
              <X className="w-5 h-5" />
            </button>
            <h2 id="invite-dialog-title" className="text-lg font-semibold mb-4">Invite to collaborate</h2>
            <form onSubmit={handleInviteSubmit} className="space-y-4">
              <input
                type="email"
                aria-label="Recipient email"
                className="w-full border rounded px-3 py-2"
                placeholder="Enter email address"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                autoFocus
              />
              <select
                aria-label="Access"
                className="w-full border rounded px-3 py-2"
                value={access}
                onChange={(e) => setAccess(e.target.value)}
                required
              >
                {accessLevels.map((level) => (
                  <option key={level.value} value={level.value}>
                    {level.label}
                  </option>
                ))}
              </select>
              <GradientButton type="submit" className="w-full" disabled={sendingInvite}>
                {sendingInvite ? "Sending..." : "Send Invite"}
              </GradientButton>
            </form>
          </div>
        </div>
      )}

      {/* Save modal (rename inline) */}
      {showSave && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/30">
          <div role="dialog" aria-modal="true" aria-label="Save diagram" className="bg-[var(--surface)] text-[var(--ink)] rounded-lg border border-[var(--line)] p-5 w-[calc(100%-24px)] max-w-sm relative">
            <button
              className="absolute top-2 right-2 text-neutral-400 hover:text-neutral-700"
              onClick={() => {
                setShowSave(false);
                setNewTitle("");
              }}
              title="Close"
            >
              <X className="w-5 h-5" />
            </button>

            <h2 className="text-lg font-semibold mb-3">Save Diagram</h2>
            <label className="block text-sm text-neutral-600 mb-2" htmlFor="diagram-title">
              Rename (optional)
            </label>
            <input
              id="diagram-title"
              type="text"
              className="w-full border rounded px-3 py-2 mb-2"
              placeholder="Enter diagram name"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              autoFocus
            />

            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                className="rounded-md border border-neutral-200 px-3 py-2 text-sm hover:bg-neutral-50"
                onClick={() => {
                  setShowSave(false);
                  setNewTitle("");
                }}
              >
                Cancel
              </button>
              <GradientButton
                type="button"
                disabled={saving || !newTitle.trim()}
                onClick={() => void doSave()}
              >
                {saving ? "Savingâ€¦" : "Save"}
              </GradientButton>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default ButtonGroup;


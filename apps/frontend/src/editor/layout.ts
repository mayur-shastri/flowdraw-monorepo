/** Persisted editor-shell preferences (panel layout, theme). */

export type SidePanelId =
  | "assistant"
  | "components"
  | "layers"
  | "history"
  | "settings";

export type ThemeMode = "light" | "dark";

export interface EditorLayoutPrefs {
  assistantOpen: boolean;
  assistantWidth: number;
  activePanel: SidePanelId | null;
  inspectorOpen: boolean;
  libraryPinned: boolean;
  theme: ThemeMode;
}

export const ASSISTANT_MIN_WIDTH = 280;
export const ASSISTANT_MAX_WIDTH = 560;
export const ASSISTANT_DEFAULT_WIDTH = 360;

const STORAGE_KEY = "flowdraw.editor.layout.v1";

export const DEFAULT_LAYOUT: EditorLayoutPrefs = {
  assistantOpen: true,
  assistantWidth: ASSISTANT_DEFAULT_WIDTH,
  activePanel: "assistant",
  inspectorOpen: true,
  libraryPinned: false,
  theme: "light",
};

export function clampAssistantWidth(width: number): number {
  if (!Number.isFinite(width)) return ASSISTANT_DEFAULT_WIDTH;
  return Math.min(
    ASSISTANT_MAX_WIDTH,
    Math.max(ASSISTANT_MIN_WIDTH, Math.round(width))
  );
}

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function prefsStorage(): StorageLike | null {
  try {
    if (typeof localStorage === "undefined") return null;
    return localStorage;
  } catch {
    return null;
  }
}

export function loadLayout(
  storage: StorageLike | null = prefsStorage()
): EditorLayoutPrefs {
  if (!storage) return { ...DEFAULT_LAYOUT };
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_LAYOUT };
    const parsed = JSON.parse(raw) as Partial<EditorLayoutPrefs>;
    return {
      assistantOpen:
        typeof parsed.assistantOpen === "boolean"
          ? parsed.assistantOpen
          : DEFAULT_LAYOUT.assistantOpen,
      assistantWidth: clampAssistantWidth(
        parsed.assistantWidth ?? DEFAULT_LAYOUT.assistantWidth
      ),
      activePanel: parsed.activePanel ?? DEFAULT_LAYOUT.activePanel,
      inspectorOpen:
        typeof parsed.inspectorOpen === "boolean"
          ? parsed.inspectorOpen
          : DEFAULT_LAYOUT.inspectorOpen,
      libraryPinned: parsed.libraryPinned === true,
      theme: parsed.theme === "dark" ? "dark" : "light",
    };
  } catch {
    return { ...DEFAULT_LAYOUT };
  }
}

export function saveLayout(
  prefs: EditorLayoutPrefs,
  storage: StorageLike | null = prefsStorage()
): void {
  if (!storage) return;
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    /* Storage full or unavailable: layout simply won't persist. */
  }
}

export function resetLayout(
  storage: StorageLike | null = prefsStorage()
): EditorLayoutPrefs {
  if (storage) {
    try {
      storage.removeItem(STORAGE_KEY);
    } catch {
      /* ignore */
    }
  }
  return { ...DEFAULT_LAYOUT };
}

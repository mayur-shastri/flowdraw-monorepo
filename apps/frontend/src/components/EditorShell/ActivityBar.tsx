import { History, Layers, LayoutGrid, Settings, Sparkles } from "lucide-react";
import type { SidePanelId } from "../../editor/layout";

interface ActivityBarProps {
  activePanel: SidePanelId | null;
  assistantOpen: boolean;
  onSelect: (panel: SidePanelId | null) => void;
}

const items: Array<{
  id: SidePanelId;
  label: string;
  Icon: typeof Sparkles;
}> = [
  { id: "assistant", label: "Assistant", Icon: Sparkles },
  { id: "components", label: "Components", Icon: LayoutGrid },
  { id: "layers", label: "Layers", Icon: Layers },
  { id: "history", label: "History", Icon: History },
];

/** Narrow VS Code-style rail. The assistant is the default primary panel. */
export function ActivityBar({ activePanel, assistantOpen, onSelect }: ActivityBarProps) {
  const isActive = (id: SidePanelId) =>
    id === "assistant" ? assistantOpen && activePanel === "assistant" : activePanel === id;

  const renderButton = (id: SidePanelId, label: string, Icon: typeof Sparkles) => {
    const active = isActive(id);
    return (
      <button
        key={id}
        type="button"
        title={label}
        aria-label={label}
        aria-pressed={active}
        onClick={() => onSelect(active ? null : id)}
        className={[
          "fd-focus relative flex h-10 w-10 items-center justify-center rounded-lg transition-colors",
          active
            ? "text-indigo-600 dark:text-indigo-400"
            : "text-neutral-400 hover:bg-neutral-100 hover:text-neutral-600 dark:hover:bg-neutral-800 dark:hover:text-neutral-300",
        ].join(" ")}
      >
        {active && (
          <span
            className="absolute left-0 h-5 w-0.5 rounded-full"
            style={{ background: "var(--fd-accent)" }}
          />
        )}
        <Icon className="h-5 w-5" strokeWidth={active ? 2.2 : 1.8} />
      </button>
    );
  };

  return (
    <nav
      aria-label="Editor panels"
      className="flex shrink-0 flex-col items-center gap-1 border-r border-neutral-200 bg-white py-2 dark:border-neutral-800 dark:bg-neutral-900"
      style={{ width: "var(--fd-rail-w)" }}
    >
      {items.map(({ id, label, Icon }) => renderButton(id, label, Icon))}
      <div className="flex-1" />
      {renderButton("settings", "Settings", Settings)}
    </nav>
  );
}

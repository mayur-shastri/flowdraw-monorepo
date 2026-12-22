import { useEffect, useRef, useState } from "react";
import { Trash2 } from "lucide-react";
import type { DrawElement, ElementStyle } from "../../types";

type AlignMode = "left" | "center-x" | "right" | "top" | "center-y" | "bottom";
type DistributeMode = "horizontal" | "vertical";

export interface GeometryPatch {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
}

interface InspectorProps {
  selectedElements: DrawElement[];
  onDraftStart?: () => void;
  onDraftEnd?: () => void;
  onStyleChange: (style: Partial<ElementStyle>) => void;
  onDelete: () => void;
  onRoutingChange?: (routing: "orthogonal" | "straight" | "curved") => void;
  onLineStyleChange?: (lineStyle: "solid" | "dashed" | "dotted") => void;
  onStartArrowChange?: (enabled: boolean) => void;
  onTextChange?: (text: string) => void;
  onPatchGeometry?: (patch: GeometryPatch) => void;
  onAlign?: (mode: AlignMode) => void;
  onDistribute?: (mode: DistributeMode) => void;
}

const SWATCHES = [
  "#0B0F19",
  "#d62828",
  "#f77f00",
  "#e9c46a",
  "#2a9d8f",
  "#4361ee",
  "#7209b7",
  "#ffffff",
];

const STROKE_WIDTHS = [1, 2, 4, 8];

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="border-b border-neutral-100 px-3 py-2.5 dark:border-neutral-800">
      <h3 className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-neutral-400">
        {title}
      </h3>
      {children}
    </section>
  );
}

/** Commits numeric edits on blur/Enter so intermediate typing never jumps. */
function NumberField({
  label,
  value,
  min,
  onCommit,
}: {
  label: string;
  value: number;
  min?: number;
  onCommit: (value: number) => void;
}) {
  const [text, setText] = useState(String(Math.round(value * 10) / 10));
  useEffect(() => {
    setText(String(Math.round(value * 10) / 10));
  }, [value]);
  const commit = () => {
    const next = parseFloat(text);
    if (Number.isFinite(next) && (min === undefined || next >= min)) {
      onCommit(next);
    } else {
      setText(String(Math.round(value * 10) / 10));
    }
  };
  return (
    <label className="flex min-w-0 items-center gap-1 text-xs text-neutral-500 dark:text-neutral-400">
      <span className="w-4 shrink-0">{label}</span>
      <input
        type="number"
        value={text}
        min={min}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        }}
        aria-label={label}
        className="fd-focus h-7 w-full min-w-0 rounded-md border border-neutral-200 bg-white px-1.5 text-xs text-neutral-800 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-100"
      />
    </label>
  );
}

function LabelField({ value, placeholder, onCommit }: {
  value: string; placeholder: string; onCommit?: (value: string) => void;
}) {
  const [draft, setDraft] = useState<string>();
  const commit = () => {
    if (draft !== undefined && draft !== value) onCommit?.(draft);
    setDraft(undefined);
  };
  return (
    <input type="text" value={draft ?? value} placeholder={placeholder}
      onChange={event => setDraft(event.currentTarget.value)} onBlur={commit}
      onKeyDown={event => {
        if (event.key === "Enter") event.currentTarget.blur();
        if (event.key === "Escape") setDraft(undefined);
      }}
      aria-label="Element label"
      className="fd-focus h-7 w-full rounded-md border border-neutral-200 bg-white px-2 text-xs text-neutral-800 placeholder:text-neutral-400 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-100"
    />
  );
}

function OpacityField({ value, mixed, onCommit }: {
  value: number; mixed: boolean; onCommit: (value: number) => void;
}) {
  const [draft, setDraft] = useState<number>();
  const pending = useRef<number>();
  const cancel = () => {
    pending.current = undefined;
    setDraft(undefined);
  };
  const commit = () => {
    const opacity = pending.current;
    cancel();
    if (opacity !== undefined && (mixed || opacity !== value)) onCommit(opacity);
  };
  return (
    <div className="mt-2 flex items-center gap-2">
      <span className="text-[11px] text-neutral-400">Opacity</span>
      <input type="range" min="0.1" max="1" step="0.1" value={draft ?? value}
        onChange={event => {
          const value = event.currentTarget.valueAsNumber;
          pending.current = value;
          setDraft(value);
        }}
        onPointerUp={commit} onPointerCancel={cancel} onBlur={commit}
        onKeyDown={event => { if (event.key === "Escape") cancel(); }}
        onKeyUp={event => {
          if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End", "PageUp", "PageDown"].includes(event.key)) commit();
        }}
        aria-label="Opacity" className="h-1 flex-1"
      />
      <span className="w-9 text-right text-[11px] text-neutral-500">
        {draft === undefined && mixed ? "Mixed" : `${Math.round((draft ?? value) * 100)}%`}
      </span>
    </div>
  );
}

function Swatches({
  colors,
  active,
  mixed,
  onPick,
  label,
}: {
  colors: string[];
  active?: string;
  mixed?: boolean;
  onPick: (color: string) => void;
  label: string;
}) {
  return (
    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={label}>
      {colors.map((color) => (
        <button
          key={color}
          type="button"
          title={color}
          aria-label={`${label} ${color}`}
          aria-pressed={active === color}
          onClick={() => onPick(color)}
          className={[
            "fd-focus h-5 w-5 rounded-full border border-neutral-300 dark:border-neutral-600",
            active === color ? "ring-2 ring-indigo-500 ring-offset-1" : "",
          ].join(" ")}
          style={{ backgroundColor: color }}
        />
      ))}
      {mixed && <span className="text-[11px] text-neutral-400">Mixed</span>}
    </div>
  );
}

/**
 * Context-sensitive right inspector. Only the controls that apply to the
 * current selection are shown; multi-selections show shared values with
 * mixed-state indicators plus arrangement actions.
 */
export function Inspector({
  selectedElements,
  onStyleChange,
  onDraftStart,
  onDraftEnd,
  onDelete,
  onRoutingChange,
  onLineStyleChange,
  onStartArrowChange,
  onTextChange,
  onPatchGeometry,
  onAlign,
  onDistribute,
}: InspectorProps) {
  if (selectedElements.length === 0) return null;

  const first = selectedElements[0];
  const style = first.style;
  const single = selectedElements.length === 1 ? first : null;
  const singleArrow = single && single.type === "arrow" ? single : null;
  const singleLine = single && single.type === "line" ? single : null;
  const isConnector = singleArrow !== null || singleLine !== null;

  const strokeValues = new Set(selectedElements.map((el) => el.style.strokeColor));
  const opacityValues = new Set(selectedElements.map((el) => el.style.opacity));

  return (
    <aside
      aria-label="Properties"
      onFocusCapture={event => { if (event.target instanceof HTMLInputElement) onDraftStart?.(); }}
      onBlur={() => onDraftEnd?.()}
      className="flex w-64 shrink-0 flex-col border-l border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-900"
    >
      <div className="flex h-12 shrink-0 items-center border-b border-neutral-200 px-3 dark:border-neutral-800">
        <span className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
          Properties
        </span>
        <span className="ml-2 rounded bg-neutral-100 px-1.5 py-0.5 text-[11px] capitalize text-neutral-500 dark:bg-neutral-800 dark:text-neutral-400">
          {selectedElements.length > 1
            ? `${selectedElements.length} selected`
            : (single?.type ?? "")}
        </span>
      </div>

      <div className="fd-scroll min-h-0 flex-1 overflow-y-auto pb-3">
        {single && (
          <Section title="Label">
            <LabelField key={single.id} value={single.text ?? ""}
              placeholder={isConnector ? "Connector label" : "Label"} onCommit={onTextChange} />
          </Section>
        )}

        {single && !isConnector && onPatchGeometry && (
          <>
            <Section title="Position">
              <div className="grid grid-cols-2 gap-1.5">
                <NumberField label="X" value={single.x} onCommit={(x) => onPatchGeometry({ x })} />
                <NumberField label="Y" value={single.y} onCommit={(y) => onPatchGeometry({ y })} />
              </div>
            </Section>
            <Section title="Size">
              <div className="grid grid-cols-2 gap-1.5">
                <NumberField label="W" value={single.width} min={1} onCommit={(width) => onPatchGeometry({ width: Math.max(1, width) })} />
                <NumberField label="H" value={single.height} min={1} onCommit={(height) => onPatchGeometry({ height: Math.max(1, height) })} />
              </div>
            </Section>
          </>
        )}

        <Section title="Appearance">
          <p className="mb-1 text-[11px] text-neutral-400">Stroke</p>
          <Swatches
            colors={SWATCHES}
            label="Stroke color"
            active={strokeValues.size === 1 ? first.style.strokeColor : undefined}
            mixed={strokeValues.size > 1}
            onPick={(strokeColor) => onStyleChange({ strokeColor })}
          />
          <div className="mt-2 flex items-center gap-1">
            {STROKE_WIDTHS.map((w) => (
              <button
                key={w}
                type="button"
                title={`${w}px stroke`}
                aria-pressed={style.strokeWidth === w && selectedElements.length === 1}
                onClick={() => onStyleChange({ strokeWidth: w })}
                className={[
                  "fd-focus flex h-6 flex-1 items-center justify-center rounded border border-neutral-200 dark:border-neutral-700",
                  style.strokeWidth === w && selectedElements.length === 1
                    ? "bg-neutral-100 ring-1 ring-indigo-500 dark:bg-neutral-800"
                    : "hover:bg-neutral-50 dark:hover:bg-neutral-800",
                ].join(" ")}
              >
                <span className="rounded-full bg-current" style={{ width: Math.min(w * 2, 8), height: Math.min(w * 2, 8) }} />
              </button>
            ))}
          </div>
          <OpacityField key={selectedElements.map(el => el.id).join(",")}
            value={opacityValues.size === 1 ? first.style.opacity : 1}
            mixed={opacityValues.size > 1} onCommit={opacity => onStyleChange({ opacity })} />
        </Section>

        {single && !isConnector && (
          <Section title="Fill">
            <Swatches
              colors={SWATCHES}
              label="Fill color"
              active={style.backgroundColor}
              onPick={(backgroundColor) => onStyleChange({ backgroundColor })}
            />
            <div className="mt-2 flex gap-1">
              {(["solid", "hachure"] as const).map((fillStyle) => (
                <button
                  key={fillStyle}
                  type="button"
                  onClick={() => onStyleChange({ fillStyle })}
                  aria-pressed={style.fillStyle === fillStyle}
                  className={[
                    "fd-focus h-6 flex-1 rounded border border-neutral-200 text-[11px] capitalize dark:border-neutral-700",
                    style.fillStyle === fillStyle
                      ? "bg-neutral-100 ring-1 ring-indigo-500 dark:bg-neutral-800"
                      : "hover:bg-neutral-50 dark:hover:bg-neutral-800",
                  ].join(" ")}
                >
                  {fillStyle}
                </button>
              ))}
            </div>
          </Section>
        )}

        {singleArrow && onRoutingChange && (
          <Section title="Routing">
            <div className="flex gap-1">
              {(["orthogonal", "straight", "curved"] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => onRoutingChange(mode)}
                  aria-pressed={(singleArrow.routing ?? "orthogonal") === mode}
                  title={mode === "orthogonal" ? "Elbow routing" : mode === "straight" ? "Direct line" : "Smooth curve"}
                  className={[
                    "fd-focus h-7 flex-1 rounded border border-neutral-200 text-[11px] capitalize dark:border-neutral-700",
                    (singleArrow.routing ?? "orthogonal") === mode
                      ? "bg-neutral-100 ring-1 ring-indigo-500 dark:bg-neutral-800"
                      : "hover:bg-neutral-50 dark:hover:bg-neutral-800",
                  ].join(" ")}
                >
                  {mode === "orthogonal" ? "Elbow" : mode}
                </button>
              ))}
            </div>
          </Section>
        )}

        {(singleArrow || singleLine) && onLineStyleChange && (
          <Section title="Line style">
            <div className="flex gap-1">
              {(["solid", "dashed", "dotted"] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => onLineStyleChange(mode)}
                  aria-pressed={((singleArrow?.lineStyle ?? singleLine?.lineStyle) ?? "solid") === mode}
                  className={[
                    "fd-focus h-7 flex-1 rounded border border-neutral-200 text-[11px] capitalize dark:border-neutral-700",
                    ((singleArrow?.lineStyle ?? singleLine?.lineStyle) ?? "solid") === mode
                      ? "bg-neutral-100 ring-1 ring-indigo-500 dark:bg-neutral-800"
                      : "hover:bg-neutral-50 dark:hover:bg-neutral-800",
                  ].join(" ")}
                >
                  {mode}
                </button>
              ))}
            </div>
            {singleArrow && onStartArrowChange && (
              <button
                type="button"
                onClick={() => onStartArrowChange(!singleArrow.startArrow)}
                aria-pressed={!!singleArrow.startArrow}
                className={[
                  "fd-focus mt-1.5 h-7 w-full rounded border border-neutral-200 text-[11px] dark:border-neutral-700",
                  singleArrow.startArrow
                    ? "bg-neutral-100 ring-1 ring-indigo-500 dark:bg-neutral-800"
                    : "hover:bg-neutral-50 dark:hover:bg-neutral-800",
                ].join(" ")}
                title="Toggle bidirectional arrowheads"
              >
                ↔ Both ends
              </button>
            )}
          </Section>
        )}

        {selectedElements.length > 1 && onAlign && onDistribute && (
          <Section title="Arrange">
            <div className="flex flex-wrap gap-1">
              {(["left", "center-x", "right", "top", "center-y", "bottom"] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  className="fd-focus h-7 flex-1 rounded border border-neutral-200 px-1 text-[11px] text-neutral-600 hover:bg-neutral-50 dark:border-neutral-700 dark:text-neutral-300 dark:hover:bg-neutral-800"
                  onClick={() => onAlign(mode)}
                  title={`Align ${mode}`}
                >
                  {mode}
                </button>
              ))}
              <button
                type="button"
                className="fd-focus h-7 flex-1 rounded border border-neutral-200 px-1 text-[11px] text-neutral-600 hover:bg-neutral-50 disabled:opacity-40 dark:border-neutral-700 dark:text-neutral-300 dark:hover:bg-neutral-800"
                onClick={() => onDistribute("horizontal")}
                disabled={selectedElements.length < 3}
                title="Distribute horizontally"
              >
                Distribute ―
              </button>
              <button
                type="button"
                className="fd-focus h-7 flex-1 rounded border border-neutral-200 px-1 text-[11px] text-neutral-600 hover:bg-neutral-50 disabled:opacity-40 dark:border-neutral-700 dark:text-neutral-300 dark:hover:bg-neutral-800"
                onClick={() => onDistribute("vertical")}
                disabled={selectedElements.length < 3}
                title="Distribute vertically"
              >
                Distribute |
              </button>
            </div>
          </Section>
        )}
      </div>

      <div className="shrink-0 border-t border-neutral-200 p-2 dark:border-neutral-800">
        <button
          type="button"
          onClick={onDelete}
          className="fd-focus flex h-8 w-full items-center justify-center gap-1.5 rounded-md text-[13px] text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950"
        >
          <Trash2 className="h-4 w-4" />
          Delete {selectedElements.length > 1 ? `${selectedElements.length} items` : "selection"}
        </button>
      </div>
    </aside>
  );
}

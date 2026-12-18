import { ElementType, ToolOption } from '../../types';
import {
  MousePointer,
  Hand,
  Pencil,
  Square,
  Circle,
  ArrowUpRight,
  Minus,
  Diamond,
  Frame,
  Eraser,
  Type,
  Wand2,
} from 'lucide-react';
import { useState } from 'react';
import AIFlowModal from './AIFlowModal';

interface ToolbarProps {
  activeTool: ElementType;
  setActiveTool: (tool: ElementType) => void;
  panActive: boolean;
  onTogglePan: () => void;
  /** Controlled AI modal (lets the assistant panel open it). */
  aiOpen?: boolean;
  onAiOpenChange?: (open: boolean) => void;
  // Optional: a callback to actually trigger AI generation on the parent
  onGenerateWithAI?: (prompt: string) => void;
}

export default function Toolbar({
  activeTool,
  setActiveTool,
  panActive,
  onTogglePan,
  aiOpen: controlledAiOpen,
  onAiOpenChange,
}: ToolbarProps) {

  const [internalAiOpen, setInternalAiOpen] = useState(false);
  const aiOpen = controlledAiOpen ?? internalAiOpen;
  const setAiOpen = onAiOpenChange ?? setInternalAiOpen;

  const tools: ToolOption[] = [
    { type: 'selection', icon: 'pointer', label: 'Select' },
    { type: 'rectangle', icon: 'square', label: 'Rectangle' },
    { type: 'ellipse', icon: 'circle', label: 'Ellipse' },
    { type: 'diamond', icon: 'diamond', label: 'Diamond' },
    { type: 'arrow', icon: 'arrow', label: 'Connector' },
    { type: 'line', icon: 'line', label: 'Line' },
    { type: 'freedraw', icon: 'pencil', label: 'Pencil' },
    { type: 'text', icon: 'text', label: 'Text' },
    { type: 'frame', icon: 'frame', label: 'Frame' },
    { type: 'eraser', icon: 'eraser', label: 'Eraser' },
  ];

  const renderIcon = (iconName: string) => {
    switch (iconName) {
      case 'pointer': return <MousePointer size={17} />;
      case 'pan': return <Hand size={17} />;
      case 'pencil': return <Pencil size={17} />;
      case 'square': return <Square size={17} />;
      case 'circle': return <Circle size={17} />;
      case 'arrow': return <ArrowUpRight size={17} />;
      case 'line': return <Minus size={17} />;
      case 'diamond': return <Diamond size={17} />;
      case 'rhombus': return <Square size={17} className='-skew-x-12' />;
      case 'frame': return <Frame size={17} />;
      case 'text': return <Type size={17} />;
      case 'eraser': return <Eraser size={17} />;
      default: return <MousePointer size={17} />;
    }
  };

  const handleOpenAI = () => setAiOpen(true);

  const buttonClass = (isActive: boolean) =>
    [
      "fd-focus flex h-8 w-8 items-center justify-center rounded-md transition-colors",
      isActive
        ? "bg-indigo-50 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300"
        : "text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800",
    ].join(" ");

  return (
    <>
      <div className="absolute left-1/2 top-3 z-20 flex -translate-x-1/2 items-center gap-0.5 rounded-xl border border-slate-200 bg-white/95 p-1 shadow-md backdrop-blur dark:border-slate-700 dark:bg-slate-900/95">
        <button
          className={buttonClass(activeTool === 'selection' && !panActive)}
          onClick={() => setActiveTool('selection')}
          title="Select"
          type="button"
          aria-pressed={activeTool === 'selection'}
        >
          {renderIcon('pointer')}
        </button>
        <button
          className={buttonClass(panActive)}
          onClick={onTogglePan}
          title="Pan (hold Space)"
          type="button"
          aria-pressed={panActive}
        >
          {renderIcon('pan')}
        </button>

        <div className="mx-1 h-5 w-px bg-slate-200 dark:bg-slate-700"></div>

        {tools.filter((t) => t.type !== 'selection').map((tool) => (
          <button
            key={tool.type}
            className={buttonClass(activeTool === tool.type && !panActive)}
            onClick={() => setActiveTool(tool.type)}
            title={tool.label}
            type="button"
            aria-pressed={activeTool === tool.type}
          >
            {renderIcon(tool.icon)}
          </button>
        ))}

        <div className="mx-1 h-5 w-px bg-slate-200 dark:bg-slate-700"></div>

        <button
          className={buttonClass(false)}
          type="button"
          onClick={handleOpenAI}
          title="Generate with AI"
          aria-label="Open AI generation modal"
        >
          <Wand2 size={17} />
        </button>
      </div>

      {/* Modal lives alongside the toolbar so it can portal nicely */}
      <AIFlowModal
        open={aiOpen}
        onOpenChange={setAiOpen}
        setAiOpen={setAiOpen}
      />
    </>
  );
}

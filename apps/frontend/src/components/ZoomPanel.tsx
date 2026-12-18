import { Maximize } from "lucide-react";
import { useCanvasContext } from "../contexts/CanvasContext/CanvasContext";

const ZoomPanel: React.FC = () => {

    const {scale, setScale} = useCanvasContext();

    const onClickMinus = (zoomStep: number, minScale: number) => {
        const steps = Math.round((scale - 1) / zoomStep);
        const newScale = Math.max(1 + (steps - 1) * zoomStep, minScale);
        setScale(Number(newScale.toFixed(2)));
    };

    const onClickPlus = (zoomStep: number, maxScale: number) => {
        const steps = Math.round((scale - 1) / zoomStep);
        const newScale = Math.min(1 + (steps + 1) * zoomStep, maxScale);
        setScale(Number(newScale.toFixed(2)));
    };

    // Use a fixed zoom step based on a constant base scale (e.g., 10% increments)
    const ZOOM_STEP = 0.1;
    const MIN_SCALE = 0.1;
    const MAX_SCALE = 5;

    return (
        <div className="absolute bottom-3 right-3 z-20 flex items-center gap-0.5 rounded-xl border border-slate-200 bg-white/95 p-1 text-sm shadow-md backdrop-blur dark:border-slate-700 dark:bg-slate-900/95">
            <button
                onClick={()=>{
                    return onClickMinus(ZOOM_STEP, MIN_SCALE);
                }}
                className="fd-focus h-8 w-8 rounded-md font-bold text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
                title="Zoom out"
                aria-label="Zoom out">
                -
            </button>
            <div className="w-12 text-center text-xs tabular-nums text-slate-600 dark:text-slate-300">
                {Math.round(scale * 100)}%
            </div>
            <button
                onClick={()=>{
                    return onClickPlus(ZOOM_STEP, MAX_SCALE);
                }}
                className="fd-focus h-8 w-8 rounded-md font-bold text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
                title="Zoom in"
                aria-label="Zoom in">
                +
            </button>
            <button
                onClick={() => window.dispatchEvent(new Event('flowdraw:fit'))}
                className="fd-focus flex h-8 w-8 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
                title="Fit to content">
                <Maximize size={14} />
            </button>
        </div>
    );
};

export default ZoomPanel;
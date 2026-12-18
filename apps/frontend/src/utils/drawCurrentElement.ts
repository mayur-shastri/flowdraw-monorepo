import { ArrowElement, ArrowPoint, Connection, DrawElement } from "../types";
import { renderElement } from "./renderElements";
import { renderArrow } from "../hooks/useRender/renderArrow";
import { inferSide, resolveAnchor } from "./anchors";

export interface ArrowPreview {
  elements: DrawElement[];
  start?: ArrowPoint | null;
  end?: ArrowPoint | null;
}

/** Live connector preview: resolved anchors, provisional sides, and a snap
 *  highlight on prospective attachments — the same geometry the commit uses. */
function drawSmartArrowPreview(
  ctx: CanvasRenderingContext2D,
  arrow: ArrowElement,
  preview: ArrowPreview
) {
  const { elements, start, end } = preview;
  const startEl = start?.elementId
    ? elements.find((el) => el.id === start.elementId)
    : undefined;
  const endEl = end?.elementId ? elements.find((el) => el.id === end.elementId) : undefined;
  const snapStart = start?.point ?? arrow.startPoint;
  const snapEnd = end?.point ?? arrow.endPoint;
  const startSide = startEl ? inferSide(startEl, snapStart) : null;
  const endSide = endEl ? inferSide(endEl, snapEnd) : null;

  const tempArrow: ArrowElement = {
    ...arrow,
    startPoint: startEl ? resolveAnchor(startEl, { side: startSide }) : snapStart,
    endPoint: endEl ? resolveAnchor(endEl, { side: endSide }) : snapEnd,
    startSide,
    endSide,
  };
  const tempConn = {
    id: "preview",
    arrowElementId: arrow.id,
    startElementId: startEl?.id,
    endElementId: endEl?.id,
    version: new Date(0),
    isDeleted: false,
    versionNonce: 0,
  } as Connection;

  for (const el of [startEl, endEl]) {
    if (!el) continue;
    ctx.save();
    ctx.strokeStyle = "#4285f4";
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 4]);
    ctx.strokeRect(el.x - 4, el.y - 4, el.width + 8, el.height + 8);
    ctx.restore();
  }

  renderArrow(ctx, tempArrow, [tempConn], elements);
}

export const drawCurrentElement = (
    currentElement: DrawElement | null, 
    canvasRef: React.RefObject<HTMLCanvasElement>,
    panOffset: { x: number; y: number },
    scale: number,
    selectedElementIds: string[],
    preview?: ArrowPreview
) => {
    if (!currentElement) return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.translate(panOffset.x, panOffset.y);
    ctx.scale(scale, scale);

    if (currentElement.type === 'arrow' && preview) {
        drawSmartArrowPreview(ctx, currentElement, preview);
    } else {
        renderElement(ctx, currentElement, (selectedElementIds.length > 1));
    }

    ctx.restore();
};

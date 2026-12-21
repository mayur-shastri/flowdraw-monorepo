import { FrameElement } from "../../types";

/** roundRect with a fallback for older canvas implementations. */
function roundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rr = (ctx as CanvasRenderingContext2D & {
    roundRect?: (x: number, y: number, w: number, h: number, r: number) => void;
  }).roundRect;
  if (typeof rr === "function") {
    rr.call(ctx, x, y, w, h, r);
    return;
  }
  ctx.rect(x, y, w, h);
}

/** Title tab height, in world units. */
export const FRAME_TITLE_HEIGHT = 24;

/**
 * Boundary container (VPC, subnet, AZ, service group): dashed rounded frame
 * with a title tab. Members are separate elements; only the frame chrome
 * renders here. The title is the element's editable `text`.
 */
export const renderFrame = (ctx: CanvasRenderingContext2D, element: FrameElement, titleColor = "#ffffff") => {
  const { x, y, width, height, style, text } = element;
  if (width <= 0 || height <= 0) return;

  const color = style.strokeColor || "#64748b";
  const radius = 10;

  ctx.save();
  if (style.fillStyle === "solid") {
    ctx.fillStyle = style.backgroundColor || "transparent";
    ctx.beginPath();
    roundedRectPath(ctx, x, y, width, height, radius);
    ctx.fill();
  }
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(1.5, style.strokeWidth || 1.5);
  ctx.setLineDash([9, 5]);
  ctx.beginPath();
  roundedRectPath(ctx, x, y, width, height, radius);
  ctx.stroke();
  ctx.restore();

  const title = (text ?? "").trim();
  if (!title) return;

  const fontSize = style.fontSize || 13;
  ctx.save();
  ctx.font = `600 ${fontSize}px ${style.fontFamily || "Arial"}`;
  const metrics = ctx.measureText(title);
  const padX = 8;
  const tabW = metrics.width + padX * 2;
  const tabH = FRAME_TITLE_HEIGHT;
  ctx.fillStyle = color;
  ctx.beginPath();
  roundedRectPath(ctx, x + 8, y - tabH / 2, tabW, tabH, tabH / 2);
  ctx.fill();
  ctx.fillStyle = titleColor;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(title, x + 8 + tabW / 2, y + 1, tabW - 4);
  ctx.restore();
};

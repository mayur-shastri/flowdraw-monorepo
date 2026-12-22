import { useEffect, useRef } from "react";
import type { Connection, DrawElement } from "../../types";
import { renderArrow } from "../../hooks/useRender/renderArrow";
import { renderDiamond } from "../../hooks/useRender/renderDiamond";
import { renderEllipse } from "../../hooks/useRender/renderEllipse";
import { renderFrame } from "../../hooks/useRender/renderFrame";
import { renderFreedraw } from "../../hooks/useRender/renderFreeDraw";
import { renderIcon } from "../../hooks/useRender/renderIcon";
import { renderLine } from "../../hooks/useRender/renderLine";
import { renderRectangle } from "../../hooks/useRender/renderRectangle";
import { renderRhombus } from "../../hooks/useRender/renderRhombus";
import { renderCenteredText } from "../../hooks/useRender/renderText";
import { subscribeIconLoads } from "../../icons/iconImageCache";
import { fitDiagramPreview } from "./previewFit";

interface Props {
  elements: DrawElement[];
  connections: Connection[];
}

function drawElement(ctx: CanvasRenderingContext2D, original: DrawElement, snapshot: Props, ink: string, paper: string, scale: number) {
  const element = ink ? {
    ...original,
    style: {
      ...original.style,
      strokeColor: ink,
      backgroundColor: original.type === "arrow" ? paper : original.style.backgroundColor,
    },
  } : original;
  const { style, x, y, width, height, angle } = element;
  // Filled shapes retain their authored text contrast. On transparent shapes
  // the preview ink also supplies the caption color.
  const label = style.fillStyle === "solid" && style.backgroundColor && style.backgroundColor !== "transparent"
    ? original : element;
  ctx.save();
  ctx.strokeStyle = style.strokeColor;
  ctx.fillStyle = style.backgroundColor;
  // Keep thin white outlines legible when large diagrams shrink into a card.
  ctx.lineWidth = ink ? Math.max(style.strokeWidth, 1.25 / scale) : style.strokeWidth;
  ctx.globalAlpha = style.opacity;
  if (angle) {
    ctx.translate(x + width / 2, y + height / 2);
    ctx.rotate(angle);
    ctx.translate(-x - width / 2, -y - height / 2);
  }
  switch (element.type) {
    case "opaque": ctx.setLineDash([5, 4]); ctx.strokeRect(x, y, Math.max(40, width), Math.max(24, height)); break;
    case "arrow": renderArrow(ctx, element, snapshot.connections, snapshot.elements); break;
    case "frame": renderFrame(ctx, element, ink ? paper : undefined); break;
    case "freedraw": renderFreedraw(ctx, element); break;
    case "icon": renderIcon(ctx, element); break;
    case "line": renderLine(ctx, element); break;
    case "rectangle": renderRectangle(ctx, element); renderCenteredText(ctx, label); break;
    case "ellipse": renderEllipse(ctx, element); renderCenteredText(ctx, label); break;
    case "diamond": renderDiamond(ctx, element); renderCenteredText(ctx, label); break;
    case "rhombus": renderRhombus(ctx, element); renderCenteredText(ctx, label); break;
    case "text": renderCenteredText(ctx, element); break;
  }
  ctx.restore();
}

export default function CanvasPreview({ elements, connections }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const liveElements = elements.filter(element => !element.isDeleted);
    const snapshot = { elements: liveElements, connections: connections.filter(connection => !connection.isDeleted) };
    let frame: number | undefined;
    const repaint = () => {
      frame = undefined;
      const { width, height } = canvas.getBoundingClientRect();
      if (!width || !height) return;
      const pixelRatio = window.devicePixelRatio || 1;
      const pixelWidth = Math.round(width * pixelRatio);
      const pixelHeight = Math.round(height * pixelRatio);
      if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
      if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
      const fit = fitDiagramPreview(elements, snapshot.connections, width, height);
      ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
      ctx.clearRect(0, 0, width, height);
      if (!fit) return;
      ctx.translate(fit.x, fit.y);
      ctx.scale(fit.scale, fit.scale);
      const style = getComputedStyle(canvas);
      const ink = style.getPropertyValue("--fd-preview-ink").trim();
      const paper = style.backgroundColor;
      for (const element of liveElements) drawElement(ctx, element, snapshot, ink, paper, fit.scale);
    };
    const schedule = () => {
      if (frame === undefined) frame = requestAnimationFrame(repaint);
    };
    const unsubscribe = subscribeIconLoads(schedule);
    const observer = new ResizeObserver(schedule);
    observer.observe(canvas);
    const themeObserver = new MutationObserver(schedule);
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    schedule();
    return () => {
      unsubscribe();
      observer.disconnect();
      themeObserver.disconnect();
      if (frame !== undefined) cancelAnimationFrame(frame);
    };
  }, [elements, connections]);

  return <canvas ref={canvasRef} className="fd-doc-canvas" />;
}

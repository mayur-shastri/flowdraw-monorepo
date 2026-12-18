import { IconElement } from "../../types";
import { getIconImage } from "../../icons/iconImageCache";

/** Space reserved under the glyph for the caption, in world units. */
export const ICON_LABEL_HEIGHT = 20;

/** Glyph square for an icon bbox: top-aligned, aspect preserved by fit. */
export function iconGlyphBox(el: IconElement): { x: number; y: number; size: number } {
  const size = Math.max(8, Math.min(el.width, el.height - ICON_LABEL_HEIGHT));
  return {
    x: el.x + (el.width - size) / 2,
    y: el.y,
    size,
  };
}

/**
 * Technology component: centered glyph (aspect-fit, tinted to the element
 * stroke color) with the editable caption below. Unknown icon ids render a
 * dashed placeholder box so old diagrams never break.
 */
export const renderIcon = (ctx: CanvasRenderingContext2D, element: IconElement) => {
  const { x, y, width, height, style, icon, text } = element;
  const color = style.strokeColor || "#334155";

  if (width <= 0 || height <= 0) return;

  const { x: gx, y: gy, size } = iconGlyphBox(element);
  const img = getIconImage(icon, color);
  if (img) {
    ctx.drawImage(img, gx, gy, size, size);
  } else {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.setLineDash([5, 4]);
    ctx.strokeRect(gx, gy, size, size);
    ctx.restore();
  }

  const label = (text ?? "").trim();
  if (label && height >= ICON_LABEL_HEIGHT + 12) {
    const fontSize = style.fontSize || 13;
    ctx.save();
    ctx.font = `${fontSize}px ${style.fontFamily || "Arial"}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.fillStyle = color;
    ctx.fillText(label, x + width / 2, y + height - ICON_LABEL_HEIGHT + 3, width);
    ctx.restore();
  }
};

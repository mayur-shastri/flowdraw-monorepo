import type { Connection, DrawElement } from "../types";
import { getTechIcon, iconDataUrl, tintedSvg } from "../icons/techIcons";
import { computeArrowPath, pathMidpoint } from "../hooks/useRender/renderArrow";
import { dashPattern } from "../hooks/useRender/dashPattern";
import { iconGlyphBox } from "../hooks/useRender/renderIcon";

/**
 * Standalone SVG export for documentation and presentations. Pure string
 * building â€” no canvas, no DOM â€” so fixtures and tests can verify output
 * headlessly. Mirrors the canvas renderers (same paths, anchors, labels).
 */

const FONT = "Arial, Helvetica, sans-serif";

function escapeXml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export interface DiagramBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function diagramBounds(elements: DrawElement[], pad = 40): DiagramBounds {
  const live = elements.filter((el) => !el.isDeleted);
  if (live.length === 0) return { x: 0, y: 0, width: 800, height: 600 };
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const el of live) {
    minX = Math.min(minX, el.x);
    minY = Math.min(minY, el.y);
    maxX = Math.max(maxX, el.x + el.width);
    maxY = Math.max(maxY, el.y + el.height);
  }
  return { x: minX - pad, y: minY - pad, width: maxX - minX + pad * 2, height: maxY - minY + pad * 2 };
}

function hexColor(color: string | undefined, fallback: string): string {
  if (!color) return fallback;
  return /^#[0-9a-fA-F]{3,8}$/.test(color) ? color : fallback;
}

function shapeFill(el: DrawElement): string {
  if (el.style.fillStyle === "solid" && el.style.backgroundColor && el.style.backgroundColor !== "transparent") {
    return hexColor(el.style.backgroundColor, "none");
  }
  return "none";
}

interface ArrowPaint {
  defs: string;
  body: string;
}

/** Arrowhead markers are emitted per color (SVG markers can't inherit). */
function paintArrow(
  points: { x: number; y: number }[],
  markerIndex: number,
  opts: {
    color: string;
    width: number;
    dash: number[];
    startArrow: boolean;
    curved: boolean;
    label?: string;
    fontSize?: number;
  }
): ArrowPaint {
  if (points.length < 2) return { defs: "", body: "" };
  const id = `ah${markerIndex}`;
  const size = Math.max(8, opts.width * 2);
  // Sleek arrowhead, matching the canvas renderer proportions.
  const head = `M0,0 L${-size * 1.2},${-size * 0.45} L${-size * 0.7},0 L${-size * 1.2},${size * 0.45} Z`;
  const marker = `<marker id="${id}" markerWidth="${size}" markerHeight="${size}" refX="0" refY="0" orient="auto" markerUnits="userSpaceOnUse" overflow="visible"><path d="${head}" fill="${opts.color}"/></marker>` +
    `<marker id="${id}s" markerWidth="${size}" markerHeight="${size}" refX="0" refY="0" orient="auto-start-reverse" markerUnits="userSpaceOnUse" overflow="visible"><path d="${head}" fill="${opts.color}"/></marker>`;

  let d: string;
  if (opts.curved && points.length > 2) {
    d = `M${points[0].x},${points[0].y}`;
    for (let i = 1; i < points.length - 1; i++) {
      const midX = (points[i].x + points[i + 1].x) / 2;
      const midY = (points[i].y + points[i + 1].y) / 2;
      d += ` Q${points[i].x},${points[i].y} ${midX},${midY}`;
    }
    const last = points[points.length - 1];
    d += ` L${last.x},${last.y}`;
  } else {
    d = points.map((p, i) => `${i === 0 ? "M" : "L"}${p.x},${p.y}`).join(" ");
  }

  const dash = opts.dash.length > 0 ? ` stroke-dasharray="${opts.dash.join(" ")}"` : "";
  let body =
    `<path d="${d}" fill="none" stroke="${opts.color}" stroke-width="${opts.width}" stroke-linejoin="round" stroke-linecap="round"${dash} marker-end="url(#${id})"` +
    (opts.startArrow ? ` marker-start="url(#${id}s)"` : "") + "/>";

  const label = (opts.label ?? "").trim();
  if (label) {
    const mid = pathMidpoint(points);
    const fs = opts.fontSize || 14;
    const w = label.length * fs * 0.6 + 12;
    const h = fs + 8;
    body +=
      `<rect x="${mid.x - w / 2}" y="${mid.y - h / 2}" width="${w}" height="${h}" fill="#ffffff" stroke="${opts.color}" stroke-width="1"/>` +
      `<text x="${mid.x}" y="${mid.y + 1}" text-anchor="middle" dominant-baseline="central" font-family="${FONT}" font-size="${fs}" fill="${opts.color}">${escapeXml(label)}</text>`;
  }
  return { defs: marker, body };
}

export function exportDiagramSvg(
  elements: DrawElement[],
  connections: Connection[],
  opts?: { background?: string; padding?: number }
): string {
  const live = elements.filter((el) => !el.isDeleted);
  const bounds = diagramBounds(elements, opts?.padding);
  const defs: string[] = [];
  const parts: string[] = [];

  for (const el of live) {
    const stroke = hexColor(el.style.strokeColor, "#1e1e1e");
    const w = el.style.strokeWidth || 2;
    switch (el.type) {
      case "opaque":
        parts.push(`<rect x="${el.x}" y="${el.y}" width="${Math.max(40, el.width)}" height="${Math.max(24, el.height)}" fill="none" stroke="${stroke}" stroke-dasharray="5 4"/>`);
        break;
      case "rectangle":
        parts.push(
          `<rect x="${el.x}" y="${el.y}" width="${el.width}" height="${el.height}" rx="8" fill="${shapeFill(el)}" stroke="${stroke}" stroke-width="${w}"/>`
        );
        break;
      case "ellipse":
        parts.push(
          `<ellipse cx="${el.x + el.width / 2}" cy="${el.y + el.height / 2}" rx="${el.width / 2}" ry="${el.height / 2}" fill="${shapeFill(el)}" stroke="${stroke}" stroke-width="${w}"/>`
        );
        break;
      case "diamond":
      case "rhombus": {
        const skew = el.type === "rhombus" ? el.width * 0.25 : 0;
        const pts =
          el.type === "diamond"
            ? `${el.x + el.width / 2},${el.y} ${el.x + el.width},${el.y + el.height / 2} ${el.x + el.width / 2},${el.y + el.height} ${el.x},${el.y + el.height / 2}`
            : `${el.x + skew},${el.y} ${el.x + el.width},${el.y} ${el.x + el.width - skew},${el.y + el.height} ${el.x},${el.y + el.height}`;
        parts.push(
          `<polygon points="${pts}" fill="${shapeFill(el)}" stroke="${stroke}" stroke-width="${w}" stroke-linejoin="round"/>`
        );
        break;
      }
      case "freedraw": {
        const pts = (el.points ?? []).map((p) => `${p.x},${p.y}`).join(" ");
        if (pts) parts.push(`<polyline points="${pts}" fill="none" stroke="${stroke}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`);
        break;
      }
      case "text": {
        const fs = el.style.fontSize || 16;
        parts.push(
          `<text x="${el.x + el.width / 2}" y="${el.y + el.height / 2 + 1}" text-anchor="middle" dominant-baseline="central" font-family="${FONT}" font-size="${fs}" fill="${stroke}">${escapeXml(el.text ?? "")}</text>`
        );
        break;
      }
      case "icon": {
        const def = getTechIcon(el.icon);
        const { x: gx, y: gy, size } = iconGlyphBox(el);
        if (def?.mode === "original") {
          // Isolate gradients and IDs when one logo occurs more than once.
          parts.push(`<image x="${gx}" y="${gy}" width="${size}" height="${size}" href="${escapeXml(iconDataUrl(def))}"/>`);
        } else if (def) {
          parts.push(
            tintedSvg(def, stroke).trim().replace(/^<svg\b([^>]*)>/, (_, attributes: string) => {
              const artwork = attributes.replace(/\s(?:x|y|width|height)="[^"]*"/g, "");
              return `<svg x="${gx}" y="${gy}" width="${size}" height="${size}"${artwork}>`;
            })
          );
        } else {
          parts.push(
            `<rect x="${gx}" y="${gy}" width="${size}" height="${size}" fill="none" stroke="${stroke}" stroke-width="1.5" stroke-dasharray="5 4"/>`
          );
        }
        const label = (el.text ?? "").trim();
        if (label) {
          const fs = el.style.fontSize || 13;
          parts.push(
            `<text x="${el.x + el.width / 2}" y="${el.y + el.height - 20 + 3 + fs / 2}" text-anchor="middle" dominant-baseline="central" font-family="${FONT}" font-size="${fs}" fill="${stroke}">${escapeXml(label)}</text>`
          );
        }
        break;
      }
      case "frame": {
        parts.push(
          `<rect x="${el.x}" y="${el.y}" width="${el.width}" height="${el.height}" rx="10" fill="${shapeFill(el)}" stroke="${stroke}" stroke-width="${Math.max(1.5, w)}" stroke-dasharray="9 5"/>`
        );
        const title = (el.text ?? "").trim();
        if (title) {
          const fs = el.style.fontSize || 13;
          const tabW = title.length * fs * 0.6 + 16;
          const tabH = 24;
          parts.push(
            `<rect x="${el.x + 8}" y="${el.y - tabH / 2}" width="${tabW}" height="${tabH}" rx="${tabH / 2}" fill="${stroke}"/>` +
            `<text x="${el.x + 8 + tabW / 2}" y="${el.y + 1}" text-anchor="middle" dominant-baseline="central" font-family="${FONT}" font-size="${fs}" font-weight="600" fill="#ffffff">${escapeXml(title)}</text>`
          );
        }
        break;
      }
      case "arrow": {
        const path = computeArrowPath(el, connections, elements);
        const painted = paintArrow(path, defs.length, {
          color: stroke,
          width: w,
          dash: dashPattern(el.lineStyle, w),
          startArrow: el.startArrow ?? false,
          curved: el.routing === "curved",
          label: el.text,
          fontSize: el.style.fontSize,
        });
        defs.push(painted.defs);
        parts.push(painted.body);
        break;
      }
      case "line":
        parts.push(
          `<line x1="${el.startPoint.x}" y1="${el.startPoint.y}" x2="${el.endPoint.x}" y2="${el.endPoint.y}" stroke="${stroke}" stroke-width="${w}" stroke-linecap="round"${el.lineStyle && el.lineStyle !== "solid" ? ` stroke-dasharray="${dashPattern(el.lineStyle, w).join(" ")}"` : ""}/>`
        );
        break;
      default:
        break;
    }
  }

  // Generic centered captions for shapes that don't paint their own.
  for (const el of live) {
    if (
      el.text && el.text.trim() !== "" &&
      el.type !== "freedraw" && el.type !== "line" &&
      el.type !== "icon" && el.type !== "frame" && el.type !== "arrow"
    ) {
      const fs = el.style.fontSize || 16;
      parts.push(
        `<text x="${el.x + el.width / 2}" y="${el.y + el.height / 2 + 1}" text-anchor="middle" dominant-baseline="central" font-family="${FONT}" font-size="${fs}" fill="${hexColor(el.style.strokeColor, "#1e1e1e")}">${escapeXml(el.text)}</text>`
      );
    }
  }

  const bg = opts?.background
    ? `<rect x="${bounds.x}" y="${bounds.y}" width="${bounds.width}" height="${bounds.height}" fill="${opts.background}"/>`
    : "";
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${bounds.x} ${bounds.y} ${bounds.width} ${bounds.height}" width="${bounds.width}" height="${bounds.height}" font-family="${FONT}">` +
    `<defs>${defs.join("")}</defs>` + bg + parts.join("") + `</svg>`
  );
}

import { getTechIcon, tintedSvg } from "./techIcons";

/**
 * Canvas image cache for library glyphs. SVG markup is inlined at build time
 * (?raw) and decoded through <img> elements from data URLs, so icons render
 * offline, share the browser image cache, and tint to the element color
 * (reliable on light and dark backgrounds alike).
 */

const cache = new Map<string, HTMLImageElement>();
const pending = new Map<string, Promise<unknown>>();
const listeners = new Set<() => void>();

export function iconCacheKey(svg: string, color: string): string {
  return `${color}::${svg.length}::${svg.slice(0, 64)}`;
}

/** Notify canvases that newly decoded glyphs are paintable. */
export function subscribeIconLoads(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

function emit() {
  for (const fn of listeners) {
    try {
      fn();
    } catch {
      // A redraw listener must never break image decoding.
    }
  }
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("icon decode failed"));
    img.src = url;
  });
}

/**
 * The decoded glyph for an icon id + color, or null while it decodes (callers
 * draw a placeholder and repaint on notify). Never throws: unknown ids and
 * decode failures yield null.
 */
export function getIconImage(iconId: string | undefined, color: string): HTMLImageElement | null {
  const def = getTechIcon(iconId);
  if (!def) return null;
  const svg = tintedSvg(def, color);
  const key = iconCacheKey(svg, color);
  const hit = cache.get(key);
  if (hit) return hit.complete && hit.naturalWidth > 0 ? hit : null;
  if (!pending.has(key)) {
    const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    const job = loadImage(url).then(
      (img) => {
        cache.set(key, img);
        pending.delete(key);
        emit();
        return img;
      },
      () => {
        pending.delete(key);
        // No pixels changed. Emitting here would immediately retry on repaint.
        throw new Error("icon decode failed");
      }
    );
    // Avoid unhandled rejections for callers that only poll the cache.
    job.catch(() => undefined);
    pending.set(key, job);
  }
  return null;
}

/** Warm the cache (app start). Resolves when every glyph decoded. */
export async function preloadIcons(
  ids: string[],
  colors: string[]
): Promise<void> {
  const jobs: Array<Promise<unknown>> = [];
  for (const id of ids) {
    const def = getTechIcon(id);
    if (!def) continue;
    for (const color of colors) {
      const svg = tintedSvg(def, color);
      const key = iconCacheKey(svg, color);
      if (cache.has(key) || pending.has(key)) continue;
      const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
      const job = loadImage(url).then(
        (img) => {
          cache.set(key, img);
          pending.delete(key);
        },
        () => {
          pending.delete(key);
        }
      );
      pending.set(key, job);
      jobs.push(job);
    }
  }
  await Promise.all(jobs);
  emit();
}

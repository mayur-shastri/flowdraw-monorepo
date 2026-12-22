/**
 * Technology component library: stable ids, categories, aliases, and artwork.
 *
 * Brand artwork comes from Simple Icons v15.22.0 (CC0 1.0 Universal, vendored
 * under src/assets/tech-icons), the AWS Architecture Icons package, and
 * upstream project artwork. Generic glyphs are original FlowDraw artwork.
 * See docs/ICONS.md for sources, licensing, and how to add an icon.
 *
 * The `id` is the stable, serializable identity of a component: it is stored
 * on IconElement.icon, survives save/load/undo/collab, and must never be
 * reused for a different technology.
 */

import { componentCatalog, componentDefinitions, type ComponentDefinition, type IconCategory } from "@flowdraw/core/diagram";
export { ICON_CATEGORIES } from "@flowdraw/core/diagram";
export type { IconCategory };

export interface TechIconDef {
  /** Stable serializable identity. Never reuse for another technology. */
  id: string;
  /** Display name shown in the library and used as the default label. */
  name: string;
  /** Extra search terms (service names, abbreviations, former names). */
  aliases: string[];
  category: IconCategory;
  /** Raw SVG markup (24x24). Brand icons fill with `fill`; originals stroke. */
  svg: string;
  /** Preserve supplied colors for official service artwork. */
  mode: "fill" | "stroke" | "original";
  /**
   * Suggested element stroke color applied at creation. Brand hex for brand
   * marks; slate for originals (recolorable by the user afterwards).
   */
  brandColor: string;
}

// Vite inlines every glyph at build time: no runtime fetch, works offline,
// cacheable with the bundle.
const modules = import.meta.glob<string>("../assets/tech-icons/*.svg", {
  query: "?raw",
  import: "default",
  eager: true,
});

const raw = (file: string): string => {
  const key = `../assets/tech-icons/${file}.svg`;
  const svg = modules[key];
  if (!svg) throw new Error(`Tech icon SVG missing: ${file}`);
  // The standalone export embeds some icons as encoded SVG. Normalize the
  // source first so checkout line endings cannot change the generated file.
  return svg.replace(/\r\n/g, "\n");
};

function buildIcon(input: ComponentDefinition): TechIconDef {
  return {
    id: input.id,
    name: input.name,
    aliases: [...(input.aliases ?? [])],
    category: input.category,
    svg: raw(input.artwork?.file ?? "deploy-box"),
    mode: input.artwork ? input.artwork.mode ?? "fill" : "stroke",
    brandColor: input.artwork?.brandColor ?? "#334155",
  };
}

export const TECH_ICONS: TechIconDef[] = componentDefinitions.map(buildIcon);

const byId = new Map<string, TechIconDef>(TECH_ICONS.map((d) => [d.id, d]));

/** Look up an icon by stable id. Unknown ids return undefined (never throw). */
export function getTechIcon(id: string | undefined): TechIconDef | undefined {
  if (!id) return undefined;
  return byId.get(id);
}

/**
 * Token search over name, id, aliases, and category label. Every token must
 * match somewhere (AND semantics); matches are ranked name-first.
 */
export function searchTechIcons(query: string): TechIconDef[] {
  return componentCatalog.search(query).flatMap(({ id }) => {
    const icon = byId.get(id);
    return icon ? [icon] : [];
  });
}

/** Tint an icon's SVG for canvas <img> use and sidebar previews. */
export function tintedSvg(def: TechIconDef, color: string): string {
  if (def.mode === "original") return def.svg;
  if (def.mode === "stroke") {
    // Originals declare stroke="currentColor": substitute, never duplicate.
    return def.svg.replace(/stroke="currentColor"/g, `stroke="${color}"`);
  }
  return def.svg
    .replace(/<svg([^>]*)>/, `<svg$1><g fill="${color}">`)
    .replace(/<\/svg>$/, "</g></svg>");
}

export function iconDataUrl(def: TechIconDef, color = def.brandColor): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(tintedSvg(def, color))}`;
}

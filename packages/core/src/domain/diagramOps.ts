import { isSupportedPrimitive } from "./codec.js";
import type { Connection, DrawElement, FrameElement, Point } from "./model.js";

/**
 * Pure diagram operations: alignment, distribution, duplication, z-order,
 * frames, and aspect-preserving resize. No React, no canvas — reusable from
 * event handlers, import/export, and future agent tooling.
 */

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function bboxOf(el: DrawElement): Box {
  return { x: el.x, y: el.y, width: el.width, height: el.height };
}

export function bboxUnion(boxes: Box[]): Box | null {
  if (boxes.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const b of boxes) {
    minX = Math.min(minX, b.x);
    minY = Math.min(minY, b.y);
    maxX = Math.max(maxX, b.x + b.width);
    maxY = Math.max(maxY, b.y + b.height);
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

const byId = (elements: DrawElement[]): Map<string, DrawElement> =>
  new Map(elements.map((el) => [el.id, el]));

/** Transitive member ids of a frame (frames may nest). */
export function frameDescendants(elements: DrawElement[], frameId: string): string[] {
  const map = byId(elements);
  const out: string[] = [];
  const visit = (id: string, guard: Set<string>): void => {
    if (guard.has(id)) return;
    guard.add(id);
    const el = map.get(id);
    if (!el || el.type !== "frame" || el.isDeleted) return;
    for (const child of (el as FrameElement).children) {
      if (!guard.has(child)) {
        out.push(child);
        visit(child, guard);
      }
    }
  };
  visit(frameId, new Set());
  return out;
}

/**
 * Shift every moved element by its delta; members of moved frames follow
 * unless explicitly moved themselves. Arrows shift whole (ends + waypoints),
 * preserving their routed intent in the new location.
 */
export function moveWithFrames(
  elements: DrawElement[],
  deltas: Map<string, Point>
): DrawElement[] {
  const map = byId(elements);
  const resolved = new Map<string, Point>(deltas);
  for (const [id] of deltas) {
    const el = map.get(id);
    if (el && el.type === "frame" && !el.isDeleted) {
      for (const child of frameDescendants(elements, id)) {
        if (!resolved.has(child)) resolved.set(child, deltas.get(id)!);
      }
    }
  }
  return elements.map((el) => {
    const d = resolved.get(el.id);
    if (!d || el.isDeleted || el.type === "opaque") return el;
    if (el.type === "arrow") {
      const shift = (p: Point): Point => ({ x: p.x + d.x, y: p.y + d.y });
      return {
        ...el,
        x: el.x + d.x,
        y: el.y + d.y,
        startPoint: shift(el.startPoint),
        endPoint: shift(el.endPoint),
        waypoints: el.waypoints?.map(shift),
      };
    }
    if (el.type === "line") {
      const shift = (point: Point): Point => ({ x: point.x + d.x, y: point.y + d.y });
      return {
        ...el,
        x: el.x + d.x,
        y: el.y + d.y,
        startPoint: shift(el.startPoint),
        endPoint: shift(el.endPoint),
      };
    }
    if (el.type === "freedraw" && el.points) {
      return {
        ...el,
        x: el.x + d.x,
        y: el.y + d.y,
        points: el.points.map((p) => ({ x: p.x + d.x, y: p.y + d.y })),
      };
    }
    return { ...el, x: el.x + d.x, y: el.y + d.y };
  });
}

export type AlignMode = "left" | "center-x" | "right" | "top" | "center-y" | "bottom";

function anchorOf(box: Box, mode: AlignMode): number {
  switch (mode) {
    case "left": return box.x;
    case "center-x": return box.x + box.width / 2;
    case "right": return box.x + box.width;
    case "top": return box.y;
    case "center-y": return box.y + box.height / 2;
    case "bottom": return box.y + box.height;
  }
}

/** Align the selection to its own union bbox edge/center. */
export function alignElements(
  elements: DrawElement[],
  ids: string[],
  mode: AlignMode
): DrawElement[] {
  const targets = elements.filter((el) => ids.includes(el.id) && !el.isDeleted);
  if (targets.length < 2) return elements;
  const union = bboxUnion(targets.map(bboxOf));
  if (!union) return elements;
  const goal = anchorOf(union, mode);
  const horizontal = mode === "left" || mode === "center-x" || mode === "right";
  const deltas = new Map<string, Point>();
  for (const el of targets) {
    const box = bboxOf(el);
    const current = anchorOf(box, mode);
    const d = goal - current;
    deltas.set(el.id, horizontal ? { x: d, y: 0 } : { x: 0, y: d });
  }
  return moveWithFrames(elements, deltas);
}

export type DistributeMode = "horizontal" | "vertical";

/** Even out gaps between 3+ elements along an axis. No-op otherwise. */
export function distributeElements(
  elements: DrawElement[],
  ids: string[],
  mode: DistributeMode
): DrawElement[] {
  const targets = elements.filter((el) => ids.includes(el.id) && !el.isDeleted);
  if (targets.length < 3) return elements;
  const horizontal = mode === "horizontal";
  const spanOf = (el: DrawElement): [number, number] =>
    horizontal ? [el.x, el.x + el.width] : [el.y, el.y + el.height];
  const sorted = [...targets].sort((a, b) => spanOf(a)[0] - spanOf(b)[0]);
  const start = spanOf(sorted[0])[0];
  const end = Math.max(...sorted.map((el) => spanOf(el)[1]));
  const totalSize = sorted.reduce((sum, el) => sum + (spanOf(el)[1] - spanOf(el)[0]), 0);
  const gap = (end - start - totalSize) / (sorted.length - 1);
  if (!Number.isFinite(gap)) return elements;
  const deltas = new Map<string, Point>();
  let cursor = start;
  for (const el of sorted) {
    const [min] = spanOf(el);
    const d = cursor - min;
    deltas.set(el.id, horizontal ? { x: d, y: 0 } : { x: 0, y: d });
    cursor += spanOf(el)[1] - spanOf(el)[0] + gap;
  }
  return moveWithFrames(elements, deltas);
}

/** One step toward the top, preserving relative order (stable). */
export function bringForward(elements: DrawElement[], ids: string[]): DrawElement[] {
  const selected = new Set(ids);
  const next = [...elements];
  for (let i = next.length - 2; i >= 0; i--) {
    if (selected.has(next[i].id) && !selected.has(next[i + 1].id)) {
      [next[i], next[i + 1]] = [next[i + 1], next[i]];
    }
  }
  return next;
}

/** One step toward the bottom, preserving relative order (stable). */
export function sendBackward(elements: DrawElement[], ids: string[]): DrawElement[] {
  const selected = new Set(ids);
  const next = [...elements];
  for (let i = 1; i < next.length; i++) {
    if (selected.has(next[i].id) && !selected.has(next[i - 1].id)) {
      [next[i], next[i - 1]] = [next[i - 1], next[i]];
    }
  }
  return next;
}

export interface DuplicateResult {
  elements: DrawElement[];
  connections: Connection[];
  /** Ids of the copies, in the same relative order (for selection). */
  newIds: string[];
}

const OFFSET = 24;

/**
 * Duplicate a selection with fresh ids, shifted down-right. Arrows keep their
 * attachments: relationships inside the set are rewired to the copies, ones
 * pointing outside keep pointing at the originals. Frame membership follows
 * the same rule. Returns the merged arrays plus the new ids.
 */
export function duplicateElements(
  elements: DrawElement[],
  connections: Connection[],
  ids: string[],
  idFactory: () => string
): DuplicateResult {
  const selected = new Set(ids.filter((id) => elements.some((el) => el.id === id && !el.isDeleted && el.type !== "opaque")));
  if (selected.size === 0) return { elements, connections, newIds: [] };

  const idMap = new Map<string, string>();
  for (const id of selected) idMap.set(id, idFactory());
  const connMap = new Map<string, string>();
  for (const conn of connections) {
    if (!conn.isDeleted && selected.has(conn.arrowElementId)) {
      connMap.set(conn.id, idFactory());
    }
  }
  const shift = (p: Point): Point => ({ x: p.x + OFFSET, y: p.y + OFFSET });
  const remapBackReferences = (ids: string[]): string[] => ids.flatMap(id => {
    const copy = connMap.get(id);
    return copy ? [copy] : [];
  });

  const newIds: string[] = [];
  const copies: DrawElement[] = [];
  for (const el of elements) {
    if (!selected.has(el.id)) continue;
    const nid = idMap.get(el.id)!;
    newIds.push(nid);
    // Each branch spreads the narrowed element so the copy keeps a valid
    // member type of the DrawElement union.
    if (el.type === "arrow") {
      copies.push({
        ...el,
        id: nid,
        x: el.x + OFFSET,
        y: el.y + OFFSET,
        isSelected: true,
        connectionIds: remapBackReferences(el.connectionIds ?? []),
        connectionId: connMap.get(el.connectionId) ?? idFactory(),
        startPoint: shift(el.startPoint),
        endPoint: shift(el.endPoint),
        waypoints: el.waypoints?.map(shift),
      });
      continue;
    }
    if (el.type === "line") {
      copies.push({ ...el, id: nid, x: el.x + OFFSET, y: el.y + OFFSET,
        isSelected: true, startPoint: shift(el.startPoint), endPoint: shift(el.endPoint) });
      continue;
    }
    if (el.type === "freedraw") {
      copies.push({
        ...el,
        id: nid,
        x: el.x + OFFSET,
        y: el.y + OFFSET,
        isSelected: true,
        connectionIds: remapBackReferences(el.connectionIds ?? []),
        points: (el.points ?? []).map(shift),
      });
      continue;
    }
    if (el.type === "frame") {
      copies.push({
        ...el,
        id: nid,
        x: el.x + OFFSET,
        y: el.y + OFFSET,
        isSelected: true,
        connectionIds: remapBackReferences(el.connectionIds ?? []),
        children: el.children.flatMap(child => {
          const mapped = idMap.get(child);
          return mapped ? [mapped] : [];
        }),
      });
      continue;
    }
    copies.push({
      ...el,
      id: nid,
      x: el.x + OFFSET,
      y: el.y + OFFSET,
      isSelected: true,
      connectionIds: remapBackReferences(el.connectionIds ?? []),
    });
  }

  const merged = elements.map((el) =>
    selected.has(el.id) ? { ...el, isSelected: false } : el
  );
  merged.push(...copies);

  // Shapes outside the set that a duplicated connector still points at gain
  // the new connection id (shared attachment, distinct relationship).
  const extraPatches = new Map<string, string[]>();
  const newConnections: Connection[] = [];
  for (const conn of connections) {
    const nid = connMap.get(conn.id);
    if (!nid) continue;
    newConnections.push({
      ...conn,
      id: nid,
      arrowElementId: idMap.get(conn.arrowElementId) ?? conn.arrowElementId,
      startElementId: conn.startElementId
        ? idMap.get(conn.startElementId) ?? conn.startElementId
        : undefined,
      endElementId: conn.endElementId
        ? idMap.get(conn.endElementId) ?? conn.endElementId
        : undefined,
      versionNonce: 0,
    });
    for (const endId of [conn.startElementId, conn.endElementId]) {
      if (endId && !selected.has(endId)) {
        const list = extraPatches.get(endId) ?? [];
        list.push(nid);
        extraPatches.set(endId, list);
      }
    }
  }

  const finalElements = merged.map((el) => {
    const extra = extraPatches.get(el.id);
    if (!extra) return el;
    const ids = el.connectionIds ?? [];
    return {
      ...el,
      connectionIds: [...ids, ...extra.filter((c) => !ids.includes(c))],
    };
  });

  return { elements: finalElements, connections: [...connections, ...newConnections], newIds };
}

/**
 * Wrap a selection in a titled boundary frame. The frame is inserted just
 * below the lowest selected element so it paints behind its members.
 */
export function wrapInFrame(
  elements: DrawElement[],
  ids: string[],
  title: string,
  idFactory: () => string
): { elements: DrawElement[]; frameId: string | null } {
  const targets = elements.filter((el) => ids.includes(el.id) && !el.isDeleted);
  if (targets.length === 0) return { elements, frameId: null };
  const PAD = 28;
  const union = bboxUnion(targets.map(bboxOf));
  if (!union) return { elements, frameId: null };
  const frameId = idFactory();
  const frame: FrameElement = {
    id: frameId,
    type: "frame",
    text: title,
    children: targets.map((el) => el.id),
    x: union.x - PAD,
    y: union.y - PAD,
    width: union.width + PAD * 2,
    height: union.height + PAD * 2,
    angle: 0,
    style: {
      strokeColor: "#64748b",
      backgroundColor: "transparent",
      strokeWidth: 2,
      fillStyle: "solid",
      opacity: 1,
    },
    isSelected: false,
    connectionIds: [],
    version: 0,
    versionNonce: 0,
    isDeleted: false,
  };
  // Insert just below the lowest selected index (paints behind members).
  let insertAt = elements.length;
  elements.forEach((el, i) => {
    if (ids.includes(el.id)) insertAt = Math.min(insertAt, i);
  });
  const next = [...elements];
  next.splice(insertAt, 0, frame as DrawElement);
  return { elements: next, frameId };
}

/**
 * Remap every id in an imported diagram to fresh ones, rewriting all internal
 * references (connector ends, arrow links, frame members, shape back-refs).
 * Unknown element types are dropped; returns the clean arrays plus counts.
 */
export interface ImportResult {
  elements: DrawElement[];
  connections: Connection[];
  imported: number;
  skipped: number;
}

export function remapImportIds(
  elements: DrawElement[],
  connections: Connection[],
  idFactory: () => string
): ImportResult {
  const known = elements.filter((el) => el && isSupportedPrimitive(el.type));
  const skipped = elements.length - known.length;
  const idMap = new Map<string, string>();
  for (const el of known) {
    if (!el.id || idMap.has(el.id)) continue;
    idMap.set(el.id, idFactory());
  }
  const connMap = new Map<string, string>();
  for (const c of connections) {
    if (!c || !c.id || !c.arrowElementId || !idMap.has(c.arrowElementId)) continue;
    connMap.set(c.id, idFactory());
  }
  const remappedElements = known
    .filter((el) => idMap.has(el.id))
    .map((el): DrawElement => {
      const next = {
        ...el,
        id: idMap.get(el.id)!,
        isSelected: false,
        connectionIds: (el.connectionIds ?? [])
          .map((id) => connMap.get(id))
          .filter((id): id is string => typeof id === "string"),
      };
      if (next.type === "arrow") {
        const elConnId = (el as { connectionId?: string }).connectionId;
        const oldConn = connections.find((c) => c.id === elConnId);
        const newConnId = oldConn ? connMap.get(oldConn.id) : undefined;
        return {
          ...next,
          connectionId: newConnId ?? idFactory(),
          waypoints: next.waypoints?.map((p) => ({ ...p })),
          startPoint: { ...next.startPoint },
          endPoint: { ...next.endPoint },
        };
      }
      if (next.type === "freedraw") {
        return { ...next, points: (next.points ?? []).map((p) => ({ ...p })) };
      }
      if (next.type === "frame") {
        return {
          ...next,
          children: next.children
            .map((c) => idMap.get(c))
            .filter((c): c is string => typeof c === "string"),
        };
      }
      return next;
    });
  const remappedConnections = connections
    .filter((c) => connMap.has(c.id))
    .map((c): Connection => ({
      ...c,
      id: connMap.get(c.id)!,
      arrowElementId: idMap.get(c.arrowElementId) ?? c.arrowElementId,
      startElementId: c.startElementId ? idMap.get(c.startElementId) : undefined,
      endElementId: c.endElementId ? idMap.get(c.endElementId) : undefined,
    }));
  // Drop connector ends that point outside the import (nothing to attach to).
  for (const c of remappedConnections) {
    if (c.startElementId && ![...idMap.values()].includes(c.startElementId)) {
      c.startElementId = undefined;
      c.startAngle = undefined;
    }
    if (c.endElementId && ![...idMap.values()].includes(c.endElementId)) {
      c.endElementId = undefined;
      c.endAngle = undefined;
    }
  }
  return {
    elements: remappedElements,
    connections: remappedConnections,
    imported: remappedElements.length,
    skipped,
  };
}

export type ResizeDirectionKind =
  | "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";

/**
 * Uniform-scale resize preserving aspect ratio (icons). Corners anchor at the
 * opposite corner; edges scale uniformly anchored at the opposite edge, so a
 * plain side-drag never distorts the glyph.
 */
export function resizeWithAspect(
  orig: Box,
  direction: ResizeDirectionKind,
  deltaX: number,
  deltaY: number
): Box {
  const aspect = orig.height === 0 ? 1 : orig.width / orig.height;
  const growX = direction.includes("e") ? deltaX : direction.includes("w") ? -deltaX : 0;
  const growY = direction.includes("s") ? deltaY : direction.includes("n") ? -deltaY : 0;
  // Drive the scale from the dominant axis so diagonal drags feel natural.
  const scaleX = orig.width === 0 ? 1 : (orig.width + growX) / orig.width;
  const scaleY = orig.height === 0 ? 1 : (orig.height + growY) / orig.height;
  const usesBoth = growX !== 0 && growY !== 0;
  const s = usesBoth
    ? Math.abs(growX) >= Math.abs(growY) ? scaleX : scaleY
    : growX !== 0 ? scaleX : scaleY;
  const newWidth = Math.max(8, orig.width * s);
  const newHeight = Math.max(8, newWidth / aspect);
  let x = orig.x;
  let y = orig.y;
  if (direction.includes("w")) x = orig.x + orig.width - newWidth;
  if (direction.includes("n")) y = orig.y + orig.height - newHeight;
  return { x, y, width: newWidth, height: newHeight };
}

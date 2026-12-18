import type { Connection, DrawElement } from "../types";
import type { AssistantContextRef } from "./types";

function elementLabel(el: DrawElement): string {
  const text = el.text?.trim().split("\n")[0];
  if (text) return text;
  if (el.type === "icon") return el.icon;
  if (el.type === "frame") return "Frame";
  return el.type;
}

/**
 * Builds stable context references from a canvas selection. Only entity
 * ids, kinds, and human-readable labels cross into the assistant — never
 * duplicated mutable canvas objects.
 */
export function buildContextRefs(
  elements: DrawElement[],
  connections: Connection[],
  selectedIds: string[]
): AssistantContextRef[] {
  const refs: AssistantContextRef[] = [];
  for (const id of selectedIds) {
    const el = elements.find((e) => e.id === id && !e.isDeleted);
    if (el) {
      refs.push({
        entityId: el.id,
        kind: el.type === "frame" ? "frame" : "node",
        label: elementLabel(el),
        alive: true,
      });
      continue;
    }
    const conn = connections.find((c) => c.id === id && !c.isDeleted);
    if (conn) {
      refs.push({
        entityId: conn.id,
        kind: "connector",
        label: `Connection ${conn.id.slice(0, 6)}`,
        alive: true,
      });
    }
  }
  return refs;
}

/** Merges new refs in, preserving existing ones and dropping duplicates. */
export function mergeContextRefs(
  current: AssistantContextRef[],
  incoming: AssistantContextRef[]
): AssistantContextRef[] {
  const seen = new Set(current.map((r) => r.entityId));
  return [...current, ...incoming.filter((r) => !seen.has(r.entityId))];
}

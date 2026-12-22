import type { CommitPatch } from "./commitPatch.js";
import type { DiagramDocument } from "./model.js";
import type { DiagramOperation } from "./operations.js";

export const collaborationVersion = 1;
export interface Revision { generation: string; revision: number; token: string }
export interface SavedRevision extends Revision { savedAt: string; savedBy: string }
export type DiagramRole = "OWNER" | "EDIT" | "VIEW";
export interface LiveSnapshot extends Revision {
  document: DiagramDocument;
  saved: SavedRevision | null;
}
export interface JoinResult extends LiveSnapshot {
  stream: string;
  role: DiagramRole;
  title: string;
  sequence: number;
  continuity?: boolean;
  undo: number;
  redo: number;
}
export type MutationCommand =
  | { operations: DiagramOperation[]; predecessors?: number[] }
  | { direction: "undo" | "redo" };
export interface MutationRequest {
  diagramId: string;
  stream: string;
  sequence: number;
  base: Revision;
  command: MutationCommand;
}
export type MutationFailure = "forbidden" | "invalid" | "generation" | "conflict" | "outcome_unknown" | "unavailable";
export type MutationReply =
  | { ok: true; duplicate?: true; changed: boolean; revision: Revision; undo: number; redo: number }
  | { ok: false; duplicate?: true; code: MutationFailure; message: string };

export interface CommitEvent extends Revision {
  stream: string;
  sequence: number;
  patch: CommitPatch;
}

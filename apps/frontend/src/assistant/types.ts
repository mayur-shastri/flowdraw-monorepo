/**
 * Assistant integration surface for the future agent harness.
 *
 * The panel renders these types and talks to the runtime only through the
 * `AssistantRuntime` interface below. A future harness (agent loop, MCP
 * client, retrieval) implements `AssistantRuntime` and passes it in — no
 * changes to the panel, composer, or context-chip UI are required.
 */

export type AssistantRole = "user" | "assistant" | "system";

export type ToolCallStatus =
  | "running"
  | "awaiting-approval"
  | "succeeded"
  | "failed";

export interface AssistantToolCall {
  id: string;
  label: string;
  status: ToolCallStatus;
  detail?: string;
}

export type ProposalStatus = "pending" | "applied" | "reverted";

export interface AssistantProposal {
  id: string;
  title: string;
  summary: string;
  status: ProposalStatus;
}

/** One row in the conversation transcript. */
export interface AssistantMessage {
  id: string;
  role: AssistantRole;
  text: string;
  streaming?: boolean;
  error?: string;
  toolCalls?: AssistantToolCall[];
  proposal?: AssistantProposal;
}

/** A canvas element attached to the composer as context. */
export interface AssistantContextRef {
  /** Stable entity id — never a duplicated canvas object. */
  entityId: string;
  kind: "node" | "connector" | "frame" | "selection";
  label: string;
  /** False when the element no longer exists on the canvas. */
  alive: boolean;
}

/** Minimal contract the future agent harness must implement. */
export interface AssistantRuntime {
  /** True when a real backend is connected; false renders the composer
   *  disabled with an explanatory hint instead of fake AI. */
  readonly connected: boolean;
  send: (text: string, context: AssistantContextRef[]) => Promise<void>;
  stop: () => void;
  applyProposal?: (proposalId: string) => Promise<void>;
  revertProposal?: (proposalId: string) => Promise<void>;
}

export function createMessageId(): string {
  return `msg-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`;
}

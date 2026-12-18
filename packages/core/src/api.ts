import type { DiagramConnectionWire, DiagramElementWire } from "./diagram.js";

/** API envelopes shared by frontend callers and backend/MCP handlers. */

export type DiagramAccess = "OWNER" | "EDIT" | "VIEW";

export interface GetDiagramResponse {
  id: string;
  title: string;
  accessLevel: DiagramAccess;
  elements: DiagramElementWire[];
  connections: DiagramConnectionWire[];
}

export interface UpdateDiagramBody {
  updatedElements: DiagramElementWire[];
  updatedConnections: DiagramConnectionWire[];
  updatedTitle: string;
}

export interface CreateDiagramResponse {
  id: string;
  message?: string;
}

export interface InviteBody {
  diagramId: string;
  email: string;
  access: "VIEW" | "EDIT";
}

export type InvitationStatus = "PENDING" | "ACCEPTED" | "REJECTED";

export interface TurnCredentials {
  urls: string | string[];
  username?: string;
  credential?: string;
}

export interface HealthResponse {
  status: "ok";
  revision?: string;
}

export interface McpGenerateBody {
  /** Matches what clients POST today (`{ userPrompt }`). */
  userPrompt: string;
  /** Optional canvas context (entity ids + labels, never raw objects). */
  context?: Array<{ entityId: string; label: string }>;
}

export interface McpGenerateResponse {
  elements: DiagramElementWire[];
  connections: DiagramConnectionWire[];
}

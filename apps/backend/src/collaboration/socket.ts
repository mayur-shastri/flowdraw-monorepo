import type { Server, Socket } from "socket.io";
import { collaborationVersion, type Revision } from "@flowdraw/core";
import supabaseAdmin from "../utils/supabaseAdmin";
import { getUserFromSupabaseId } from "../utils/getUserFromSupabaseId";
import { CollaborationError, MutationCoordinator } from "./coordinator";

export const collaborationRoom = (id: string) => "collaboration:" + id;
const colors = ["#2563eb", "#9333ea", "#0e7490", "#be185d", "#15803d", "#c2410c"];
const identifier = (value: unknown): value is string => typeof value === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(value);
export function isRevision(input: unknown): input is Revision {
  const value = input as Revision | null;
  return !!value && identifier(value.generation) && identifier(value.token) &&
    Number.isSafeInteger(value.revision) && value.revision >= 0;
}
type Reply = (result: unknown) => void;
const respond = (reply: unknown, work: () => Promise<unknown>) => {
  if (typeof reply !== "function") return;
  void work().then(reply as Reply, error => (reply as Reply)(error instanceof CollaborationError
    ? { ok: false, code: error.code, message: error.message }
    : { ok: false, code: "unavailable", message: "Live collaboration is temporarily unavailable." }));
};

export function attachCollaboration(io: Server, coordinator: MutationCoordinator) {
  io.use(async (socket, next) => {
    try {
      const { token, version } = socket.handshake.auth;
      if (version !== collaborationVersion) return next(new Error("Update FlowDraw to continue editing."));
      if (typeof token !== "string" || token.length > 8192) return next(new Error("Authentication required."));
      const { data, error } = await supabaseAdmin.auth.getUser(token);
      if (error || !data.user) return next(new Error("Authentication required."));
      const user = await getUserFromSupabaseId(data.user.id);
      const claim: unknown = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString()).exp;
      if (typeof claim !== "number" || !Number.isFinite(claim) || claim * 1000 <= Date.now()) {
        return next(new Error("Authentication expired."));
      }
      socket.data.actor = user.id;
      socket.data.expiresAt = claim * 1000;
      socket.data.name = user.name ?? "Collaborator";
      next();
    } catch { next(new Error("Authentication required.")); }
  });
  io.on("connection", socket => {
    const peer = { id: socket.id, name: String(socket.data.name).slice(0, 80),
      color: colors[[...socket.id].reduce((sum, ch) => sum + ch.charCodeAt(0), 0) % colors.length] };
    let id: string | undefined;
    let joining = false;
    let lastPresence = 0;
    const timeout = setTimeout(() => socket.disconnect(true), Math.max(0, socket.data.expiresAt - Date.now()));
    const activeDiagram = () => {
      if (!id || Date.now() >= socket.data.expiresAt) throw new CollaborationError("forbidden", "Join a diagram first.");
      return id;
    };
    socket.on("collab:join", (input: unknown, reply: unknown) => respond(reply, async () => {
      const request = input as { diagramId?: unknown; stream?: unknown; witness?: unknown } | null;
      if (!request || !identifier(request.diagramId) || joining || id && request.diagramId !== id) {
        throw new CollaborationError("invalid", "Invalid diagram join.");
      }
      const diagramId = request.diagramId;
      joining = true;
      try {
        const result = await coordinator.join(socket.data.actor, diagramId,
          identifier(request.stream) ? request.stream : undefined, async () => {
            if (!socket.connected) throw new CollaborationError("unavailable", "Socket disconnected.");
            id = diagramId;
            socket.data.diagramId = id;
            await socket.join(collaborationRoom(diagramId));
          }, isRevision(request.witness) ? request.witness : undefined);
        socket.data.peer = peer;
        socket.to(collaborationRoom(diagramId)).emit("collab:presence", peer);
        const peers = [...(io.sockets.adapter.rooms.get(collaborationRoom(diagramId)) ?? [])]
          .filter(client => client !== socket.id).map(client => io.sockets.sockets.get(client)?.data.peer).filter(Boolean);
        return { ok: true, value: result, peers };
      } finally { joining = false; }
    }));
    socket.on("collab:probe", (reply: unknown) => respond(reply, async () => {
      const diagramId = activeDiagram();
      try { return { ok: true, value: await coordinator.probe(socket.data.actor, diagramId) }; }
      catch (error) {
        if (error instanceof CollaborationError && error.code === "forbidden") revokeSockets(io, diagramId, socket.data.actor);
        throw error;
      }
    }));
    socket.on("collab:mutate", (input: unknown, reply: unknown) => respond(reply, async () => {
      if ((input as { diagramId?: unknown } | null)?.diagramId !== activeDiagram()) {
        throw new CollaborationError("forbidden", "Diagram access denied.");
      }
      return coordinator.mutate(socket.data.actor, input);
    }));
    socket.on("collab:presence", (input: unknown) => {
      if (!id || Date.now() >= socket.data.expiresAt || Date.now() - lastPresence < 45) return;
      const cursor = input as { x?: number; y?: number } | null;
      if (!cursor || !Number.isFinite(cursor.x) || !Number.isFinite(cursor.y) ||
          Math.abs(cursor.x!) > 1e7 || Math.abs(cursor.y!) > 1e7) return;
      lastPresence = Date.now();
      socket.data.peer = { ...peer, x: cursor.x, y: cursor.y };
      socket.to(collaborationRoom(id)).volatile.emit("collab:presence", socket.data.peer);
    });
    socket.on("disconnecting", () => {
      clearTimeout(timeout);
      if (id) socket.to(collaborationRoom(id)).emit("collab:left", socket.id);
    });
  });
}
export function revokeSockets(io: Server, id: string, actor?: string) {
  for (const client of io.sockets.adapter.rooms.get(collaborationRoom(id)) ?? []) {
    const socket: Socket | undefined = io.sockets.sockets.get(client);
    if (socket && (!actor || socket.data.actor === actor)) {
      socket.emit("collab:revoked");
      socket.disconnect(true);
    }
  }
}

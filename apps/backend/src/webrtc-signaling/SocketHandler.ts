import { Server } from 'socket.io';
import { v4 as uuidv4 } from 'uuid';
import supabaseAdmin from '../utils/supabaseAdmin';
import DiagramService from "../services/diagram.service";
import { getUserFromSupabaseId } from "../utils/getUserFromSupabaseId";
import { createClient, RedisClientType } from 'redis';

const availableColors = [
    'hsl(0, 70%, 50%)',
    'hsl(30, 70%, 50%)',
    'hsl(60, 70%, 50%)',
    'hsl(90, 70%, 50%)',
    'hsl(120, 70%, 50%)',
    'hsl(150, 70%, 50%)',
    'hsl(180, 70%, 50%)',
    'hsl(210, 70%, 50%)',
    'hsl(240, 70%, 50%)',
    'hsl(270, 70%, 50%)',
    'hsl(300, 70%, 50%)',
    'hsl(330, 70%, 50%)',
];

class SocketHandler {
    private redis: RedisClientType = createClient({ url: process.env.REDIS_URL });

    constructor() {
        this.redis.on("error", (error) => console.error("Redis signaling error:", error.message));
    }

    async ready() {
        return this.redis.isReady && (await this.redis.ping()) === "PONG";
    }

    async initialize(io: Server) {
        await this.redis.connect();
        io.on("connection", (socket) => {
            const peerId = uuidv4();
            let joined: { diagramId: string; canEdit: boolean } | undefined;
            let joining = false;

            const cleanup = async () => {
                const peer = joined;
                if (!peer) return;
                joined = undefined;
                socket.to(peer.diagramId).emit("peer-left", { peerId });
                await this.redis.multi()
                    .hDel("room:" + peer.diagramId, peerId)
                    .hDel("peerColors:" + peer.diagramId, peerId)
                    .exec();
            };

            socket.on("join", async (input?: { diagramId?: string; token?: string }) => {
                if (joined || joining) return;
                joining = true;
                try {
                    if (typeof input?.diagramId !== "string" || !input.diagramId || typeof input.token !== "string" || !input.token) {
                        socket.emit("auth-error", { message: "Diagram and token are required" });
                        return;
                    }
                    const { diagramId, token } = input;
                    const { data, error } = await supabaseAdmin.auth.getUser(token);
                    if (error || !data.user) {
                        socket.emit("auth-error", { message: "Diagram access denied" });
                        return;
                    }
                    const diagram = await DiagramService.getDiagram(data.user.id, diagramId);
                    const member = await getUserFromSupabaseId(data.user.id);
                    const colors = await this.redis.hVals("peerColors:" + diagramId);
                    const peerColor = availableColors.find((color) => !colors.includes(color)) ?? availableColors[0];
                    if (!socket.connected) return;
                    await this.redis.multi()
                        .hSet("room:" + diagramId, peerId, socket.id)
                        .hSet("peerColors:" + diagramId, peerId, peerColor)
                        .exec();
                    joined = { diagramId, canEdit: diagram.accessLevel !== "VIEW" };
                    if (!socket.connected) {
                        await cleanup();
                        return;
                    }
                    await socket.join(diagramId);
                    const peers = await this.redis.hKeys("room:" + diagramId);
                    const peerName = member.name || data.user.user_metadata.name || "";
                    socket.emit("joined", { peerId, peerColor, peerName, peers: peers.filter((id) => id !== peerId) });
                    socket.to(diagramId).emit("new-peer", { peerId, peerName });
                } catch {
                    await cleanup().catch(() => undefined);
                    socket.emit("auth-error", { message: "Diagram access unavailable" });
                    socket.disconnect(true);
                } finally {
                    joining = false;
                }
            });

            socket.on("signal", async (input?: { to?: string; signalType?: string; data?: unknown }) => {
                const sender = joined;
                if (!sender || typeof input?.to !== "string" || input.to === peerId ||
                    !["offer", "answer", "ice-candidate"].includes(input.signalType ?? "")) return;
                try {
                    const target = await this.redis.hGet("room:" + sender.diagramId, input.to);
                    if (target && joined === sender && io.sockets.sockets.get(target)?.rooms.has(sender.diagramId)) {
                        io.to(target).emit("signal", {
                            from: peerId,
                            canEdit: sender.canEdit,
                            signalType: input.signalType,
                            data: input.data,
                        });
                    }
                } catch {
                    socket.disconnect(true);
                }
            });

            socket.on("disconnecting", () => {
                void cleanup().catch(() => console.error("Could not clear Redis signaling metadata"));
            });
        });
    }
}

export default new SocketHandler();

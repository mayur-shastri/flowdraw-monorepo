const assert = require("node:assert/strict");
const { test } = require("node:test");

process.env.SUPABASE_URL = "http://127.0.0.1:1";
process.env.SUPABASE_SECRET_KEY = "test-key";

const supabase = require("../src/utils/supabaseAdmin").default;
const diagrams = require("../src/services/diagram.service").default;
const signaling = require("../src/webrtc-signaling/SocketHandler").default;
const prisma = require("../src/utils/prismaClient").default;

test("signaling uses server-assigned identity and the authenticated diagram room", async () => {
    const records = new Map();
    const hash = (key) => {
        if (!records.has(key)) records.set(key, new Map());
        return records.get(key);
    };
    signaling.redis = {
        connect: async () => undefined,
        hVals: async (key) => [...hash(key).values()],
        hKeys: async (key) => [...hash(key).keys()],
        hGet: async (key, entry) => hash(key).get(entry),
        multi() {
            const actions = [];
            return {
                hSet(key, entry, value) {
                    actions.push(() => hash(key).set(entry, value));
                    return this;
                },
                hDel(key, entry) {
                    actions.push(() => hash(key).delete(entry));
                    return this;
                },
                async exec() { for (const action of actions) action(); },
            };
        },
    };
    supabase.auth.getUser = async (id) => ({ data: { user: { id, user_metadata: {} } }, error: null });
    prisma.user.findUnique = async ({ where }) => ({ id: where.supabaseId, name: "Workspace name" });
    diagrams.getDiagram = async (id, diagramId) => {
        if (id === "stranger") throw new Error("Diagram not found");
        return { id: diagramId, accessLevel: id === "viewer" ? "VIEW" : "OWNER" };
    };
    let connect;
    const sockets = new Map();
    await signaling.initialize({
        sockets: { sockets },
        on(_event, callback) { connect = callback; },
        to(id) { return sockets.get(id); },
    });

    const makeSocket = (id) => {
        const handlers = new Map();
        const events = new Map();
        const socket = {
            id, connected: true, rooms: new Set(), handlers, events,
            on(event, callback) { handlers.set(event, callback); },
            emit(event, payload) { events.set(event, payload); },
            to() { return { emit() {} }; },
            async join(room) { this.rooms.add(room); },
            disconnect() { this.connected = false; },
        };
        sockets.set(id, socket);
        connect(socket);
        return socket;
    };
    const owner = makeSocket("owner");
    const viewer = makeSocket("viewer");
    const otherRoom = makeSocket("other");
    const stranger = makeSocket("stranger");
    const guest = makeSocket("guest");
    await owner.handlers.get("join")({ diagramId: "first", token: "owner" });
    await viewer.handlers.get("join")({ diagramId: "first", token: "viewer" });
    await otherRoom.handlers.get("join")({ diagramId: "second", token: "owner" });
    await stranger.handlers.get("join")({ diagramId: "first", token: "stranger" });
    await guest.handlers.get("join")({ diagramId: "first" });

    assert.equal(stranger.events.has("auth-error"), true);
    assert.equal(guest.events.has("auth-error"), true);
    assert.equal(stranger.rooms.size + guest.rooms.size, 0);

    const viewerPeer = viewer.events.get("joined").peerId;
    const ownerPeer = owner.events.get("joined").peerId;
    assert.equal(owner.events.get("joined").peerName, "Workspace name");
    await viewer.handlers.get("signal")({ to: ownerPeer, signalType: "offer", data: {} });
    assert.equal(owner.events.get("signal").from, viewerPeer);
    assert.equal(owner.events.get("signal").canEdit, false);
    await viewer.handlers.get("signal")({ to: otherRoom.events.get("joined").peerId, signalType: "offer", data: {} });
    assert.equal(otherRoom.events.has("signal"), false);
});

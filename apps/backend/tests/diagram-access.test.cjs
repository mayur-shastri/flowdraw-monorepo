const assert = require("node:assert/strict");
const { once } = require("node:events");
const { after, before, test } = require("node:test");
const express = require("express");

process.env.SUPABASE_URL = "http://127.0.0.1:1";
process.env.SUPABASE_SECRET_KEY = "test-key";
delete process.env.TURN_SECRET;
delete process.env.TURN_URL;

const supabase = require("../src/utils/supabaseAdmin").default;
const prisma = require("../src/utils/prismaClient").default;
const diagrams = require("../src/routes/diagram.route").default;
const invitations = require("../src/routes/collabInvite.route").default;
const turn = require("../src/routes/turn.route").default;
const { errorMiddleware } = require("../src/middleware.ts/error.middleware");

const roles = { owner: "OWNER", editor: "EDIT", viewer: "VIEW" };
const stored = { id: "diagram", userId: "owner", title: "Before", elements: [], connections: [] };
const usersByEmail = new Map([
    ["test@example.com", { id: "recipient" }],
    ["Legacy@example.com", { id: "legacy" }],
    ["Duplicate@example.com", { id: "duplicate-upper" }],
    ["duplicate@example.com", { id: "duplicate-lower" }],
]);
const body = {
    updatedTitle: "Saved",
    updatedElements: [{ id: "node", type: "rectangle", oldMetadata: { keep: true } }],
    updatedConnections: [],
};
let server;
let origin;
let failWrite = false;
let inviteStatus = "PENDING";
let membershipWrites = 0;

before(async () => {
    supabase.auth.getUser = async (token) => ({
        data: { user: token === "invalid" ? null : { id: token } },
        error: null,
    });
    prisma.user.findUnique = async ({ where }) =>
        where.supabaseId ? { id: where.supabaseId } : usersByEmail.get(where.email) ?? null;
    prisma.user.findMany = async ({ where, take }) => {
        assert.equal(where.email.mode, "insensitive");
        return [...usersByEmail]
            .filter(([email]) => email.toLowerCase() === where.email.equals.toLowerCase())
            .slice(0, take)
            .map(([, user]) => user);
    };
    prisma.diagram.findFirst = async ({ where, include }) => {
        const userId = where.OR[0].userId;
        assert.equal(include.collaborators.where.userId, userId);
        if (where.id !== stored.id || !roles[userId]) return null;
        return { ...stored, collaborators: userId === "owner" ? [] : [{ accessLevel: roles[userId] }] };
    };
    prisma.diagram.updateManyAndReturn = async ({ where, data }) => {
        const userId = where.OR[0].userId;
        assert.deepEqual(where.OR[1], { collaborators: { some: { userId, accessLevel: "EDIT" } } });
        if (failWrite) throw new Error("test database failure");
        return where.id === stored.id && ["OWNER", "EDIT"].includes(roles[userId])
            ? [{ ...stored, ...data }]
            : [];
    };
    prisma.collabInvitation.findFirst = async ({ where }) => {
        if (where.id === "invite" && where.userId === "viewer") {
            return { id: "invite", userId: "viewer", diagramId: "diagram", status: inviteStatus, accessLevel: "VIEW" };
        }
        return null;
    };
    prisma.collabInvitation.create = async ({ data }) => data;
    prisma.collabInvitation.updateMany = async ({ where, data }) => {
        assert.equal(where.status, "PENDING");
        if (inviteStatus !== "PENDING") return { count: 0 };
        inviteStatus = data.status;
        return { count: 1 };
    };
    prisma.collabInvitation.findUnique = async () => ({ status: inviteStatus });
    prisma.collaboration.upsert = async ({ update }) => {
        assert.deepEqual(update, {});
        membershipWrites++;
    };
    prisma.$transaction = async (run) => run(prisma);

    const app = express();
    app.use(express.json());
    app.use("/diagrams", diagrams);
    app.use("/invitations", invitations);
    app.use("/turn", turn);
    app.use(errorMiddleware);
    server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    origin = "http://127.0.0.1:" + server.address().port;
});

after(() => server?.close());

async function request(path, token, method = "GET", payload) {
    const headers = token ? { Authorization: "Bearer " + token } : {};
    if (payload) headers["Content-Type"] = "application/json";
    const result = await fetch(origin + path, { method, headers, body: JSON.stringify(payload) });
    return { status: result.status, body: await result.json() };
}

test("diagram reads and TURN credentials require membership", async () => {
    for (const [user, code] of [["owner", 200], ["editor", 200], ["viewer", 200], ["stranger", 404], ["invalid", 401], [null, 401]]) {
        const read = await request("/diagrams/get/diagram", user);
        assert.equal(read.status, code);
        if (code === 200) assert.equal(read.body.accessLevel, roles[user]);
        assert.equal((await request("/turn/get-credentials?diagramId=diagram", user)).status, code);
    }
    assert.equal((await request("/turn/get-credentials", "owner")).status, 400);
});

test("only owner and editor saves report success with the written snapshot", async () => {
    for (const [user, code] of [["owner", 200], ["editor", 200], ["viewer", 403], ["stranger", 404], [null, 401]]) {
        const save = await request("/diagrams/diagram/update", user, "PATCH", body);
        assert.equal(save.status, code);
        if (code === 200) assert.deepEqual(save.body.updatedDiagram.elements, body.updatedElements);
    }
    assert.equal((await request("/diagrams/diagram/update", "owner", "PATCH", { updatedTitle: "Incomplete" })).status, 400);
    failWrite = true;
    assert.equal((await request("/diagrams/diagram/update", "owner", "PATCH", body)).status, 500);
    failWrite = false;
});

test("invitation creation awaits ownership and only the recipient can accept", async () => {
    const invite = { diagramId: "diagram", email: "test@example.com", access: "VIEW" };
    for (const [user, code] of [["owner", 201], ["editor", 403], ["viewer", 403], ["stranger", 404], [null, 401]]) {
        assert.equal((await request("/invitations/invite", user, "POST", invite)).status, code);
    }
    const reply = { invitationId: "invite", accept: true };
    assert.equal((await request("/invitations/update-invitation-status", "editor", "PATCH", reply)).status, 404);
    for (let attempt = 0; attempt < 2; attempt++) {
        const result = await request("/invitations/update-invitation-status", "viewer", "PATCH", reply);
        assert.equal(result.status, 200);
        assert.equal(result.body.updatedInvitation.status, "ACCEPTED");
    }
    assert.equal(membershipWrites, 1);
});

test("invites use exact matches first and accept unique case-insensitive matches", async () => {
    for (const [email, userId] of [
        ["legacy@example.com", "legacy"],
        ["duplicate@example.com", "duplicate-lower"],
    ]) {
        const result = await request("/invitations/invite", "owner", "POST", { diagramId: "diagram", email, access: "VIEW" });
        assert.equal(result.status, 201);
        assert.equal(result.body.invitation.userId, userId);
    }
});

test("missing and ambiguous recipients return distinct errors", async () => {
    const send = (email) => request("/invitations/invite", "owner", "POST", { diagramId: "diagram", email, access: "EDIT" });
    const missing = await send("missing@example.com");
    assert.equal(missing.status, 404);
    assert.match(missing.body.error, /sign in to FlowDraw first/);
    const ambiguous = await send("DUPLICATE@example.com");
    assert.equal(ambiguous.status, 409);
    assert.match(ambiguous.body.error, /Use the exact email/);
});

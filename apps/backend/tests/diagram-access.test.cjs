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
const workspace = require("../src/routes/workspace.route").default;
const users = require("../src/routes/user.route").default;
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
            return { id: "invite", ownerId: "owner", userId: "viewer", diagramId: "diagram", status: inviteStatus, accessLevel: "VIEW" };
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
    prisma.$queryRaw = async (_sql, diagramId, ownerId) =>
        diagramId === "diagram" && ownerId === "owner" ? [{ id: diagramId }] : [];

    const app = express();
    app.use(express.json());
    app.use("/diagrams", diagrams);
    app.use("/diagrams", workspace);
    app.use("/users", users);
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

test("legacy snapshots reject new dangling references and protect opaque records", async () => {
    const future = { id: "future", type: "future-widget", payload: { keep: "exactly" } };
    stored.elements = [future];
    try {
        const omitted = await request("/diagrams/diagram/update", "owner", "PATCH", body);
        assert.equal(omitted.status, 409);
        const saved = await request("/diagrams/diagram/update", "editor", "PATCH", {
            ...body, updatedElements: [...body.updatedElements, future],
        });
        assert.equal(saved.status, 200);
        assert.deepEqual(saved.body.updatedDiagram.elements[1], future);
        const invalid = await request("/diagrams/diagram/update", "owner", "PATCH", {
            ...body, updatedElements: [future, ...body.updatedElements, { id: "f", type: "frame", children: ["missing"] }],
        });
        assert.equal(invalid.status, 422);
        assert.match(invalid.body.error, /missing/);
        const invalidGeometry = await request("/diagrams/diagram/update", "owner", "PATCH", {
            ...body, updatedElements: [future, { id: "bad-geometry", type: "rectangle", width: "large" }],
        });
        assert.equal(invalidGeometry.status, 422);
        assert.match(invalidGeometry.body.error, /width/);
    } finally {
        stored.elements = [];
    }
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

test("workspace title changes preserve the saved snapshot and require edit access", async () => {
    for (const [actor, status] of [[undefined, 401], ["outsider", 404], ["viewer", 403], ["editor", 200], ["owner", 200]]) {
        const result = await request("/diagrams/workspace/diagram/title", actor, "PATCH", { title: "New label" });
        assert.equal(result.status, status);
        if (status === 200) {
            assert.equal(result.body.title, "New label");
            assert.deepEqual(result.body.elements, stored.elements);
        }
    }
});

test("duplication and preview requests only expose authorized snapshots", async () => {
    const originalFind = prisma.diagram.findMany;
    const originalCreate = prisma.diagram.create;
    try {
        prisma.diagram.findMany = async ({ where, select }) => {
            assert.deepEqual(select, { id: true, elements: true, connections: true });
            assert.deepEqual(where.OR[1], { collaborators: { some: { userId: where.OR[0].userId } } });
            return roles[where.OR[0].userId] ? [stored] : [];
        };
        prisma.diagram.create = async ({ data }) => {
            assert.equal(data.userId, "editor");
            assert.deepEqual(Object.keys(data).sort(), ["connections", "elements", "title", "userId"]);
            return { id: "new-diagram" };
        };
        assert.equal((await request("/diagrams/workspace/previews", undefined, "POST", { ids: ["diagram"] })).status, 401);
        assert.deepEqual((await request("/diagrams/workspace/previews", "outsider", "POST", { ids: ["diagram"] })).body, []);
        assert.equal((await request("/diagrams/workspace/previews", "viewer", "POST", { ids: ["diagram"] })).body[0].id, "diagram");
        assert.equal((await request("/diagrams/workspace/diagram/duplicate", "viewer", "POST")).status, 403);
        assert.equal((await request("/diagrams/workspace/diagram/duplicate", "editor", "POST")).body.id, "new-diagram");
    } finally {
        prisma.diagram.findMany = originalFind;
        prisma.diagram.create = originalCreate;
    }
});

test("marking notifications read is recipient scoped and leaves invitation status untouched", async () => {
    const originalUpdate = prisma.collabInvitation.updateMany;
    const writes = [];
    try {
        prisma.collabInvitation.updateMany = async input => { writes.push(input); return { count: 1 }; };
        const api = "/invitations/notifications/read";
        const mark = (actor, body) => fetch(origin + api, {
            method: "PATCH", headers: {
                "Content-Type": "application/json", ...(actor ? { Authorization: "Bearer " + actor } : {}),
            }, body: JSON.stringify(body),
        });
        assert.equal((await mark(undefined, {})).status, 401);
        assert.equal((await mark("viewer", { id: "notice" })).status, 204);
        assert.equal((await mark("owner", {})).status, 204);
        assert.deepEqual(writes.map(write => write.where), [
            { userId: "viewer", readAt: null, id: "notice" }, { userId: "owner", readAt: null },
        ]);
        assert.ok(writes.every(write => write.data.readAt instanceof Date && !("status" in write.data)));
    } finally {
        prisma.collabInvitation.updateMany = originalUpdate;
    }
});

test("account provisioning reuses provider identity and never links a matching email", async () => {
    const { Prisma } = require("../generated/prisma");
    const originalAuth = supabase.auth.getUser;
    const originalFind = prisma.user.findUnique;
    const originalCreate = prisma.user.create;
    try {
        supabase.auth.getUser = async id => ({
            data: { user: { id, email: "shared@example.invalid", user_metadata: {},
                ...(id === "unconfirmed" ? {} : { email_confirmed_at: "2025-01-01T00:00:00Z" }) } },
            error: null,
        });
        prisma.user.findUnique = async ({ where }) => {
            assert.deepEqual(Object.keys(where), ["supabaseId"]);
            return where.supabaseId === "existing" ? { id: "preserved-user", supabaseId: "existing" } : null;
        };
        prisma.user.create = async ({ data }) => {
            if (data.supabaseId === "collision") {
                throw new Prisma.PrismaClientKnownRequestError("fixture conflict", { code: "P2002", clientVersion: "fixture" });
            }
            return { id: "new-user", ...data };
        };
        assert.equal((await request("/users/create", undefined, "POST")).status, 401);
        assert.equal((await request("/users/create", "unconfirmed", "POST")).status, 403);
        assert.equal((await request("/users/create", "collision", "POST")).status, 409);
        assert.equal((await request("/users/create", "existing", "POST")).body.createdUser.id, "preserved-user");
        assert.equal((await request("/users/create", "new", "POST")).body.createdUser.supabaseId, "new");
    } finally {
        supabase.auth.getUser = originalAuth;
        prisma.user.findUnique = originalFind;
        prisma.user.create = originalCreate;
    }
});

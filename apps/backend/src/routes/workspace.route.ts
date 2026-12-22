import { Router } from "express";
import asyncHandler from "express-async-handler";
import type { Prisma } from "../../generated/prisma";
import authMiddleware from "../middleware.ts/auth.middleware";
import DiagramService from "../services/diagram.service";
import type { AuthenticatedRequest } from "../types";
import { CustomError } from "../utils/CustomError";
import { getUserFromSupabaseId } from "../utils/getUserFromSupabaseId";
import prisma from "../utils/prismaClient";
import type { MutationCoordinator } from "../collaboration/coordinator";

const router = Router();
router.use("/workspace", authMiddleware);
const member = (userId: string): Prisma.DiagramWhereInput => ({
    OR: [{ userId }, { collaborators: { some: { userId } } }],
});

router.get("/workspace", asyncHandler(async (req: AuthenticatedRequest, res) => {
    const user = await getUserFromSupabaseId(req.user!.id);
    const rows = await prisma.diagram.findMany({
        where: member(user.id),
        select: {
            id: true, title: true, createdAt: true, updatedAt: true, userId: true,
            user: { select: { name: true } },
            collaborators: { where: { userId: user.id }, select: { accessLevel: true } },
            favourites: { where: { userId: user.id }, select: { userId: true } },
        },
    });
    res.json(rows.map(({ userId, user: owner, collaborators, favourites, ...diagram }) => ({
        ...diagram, ownerName: owner.name,
        access: userId === user.id ? "OWNER" : collaborators[0].accessLevel,
        starred: favourites.length > 0,
    })));
}));

router.post("/workspace/previews", asyncHandler(async (req: AuthenticatedRequest, res) => {
    const ids: unknown = req.body?.ids;
    if (!Array.isArray(ids) || ids.length > 12 || ids.some(id => typeof id !== "string" || id.length > 100)) {
        throw new CustomError("Provide at most 12 diagram IDs", 400);
    }
    const user = await getUserFromSupabaseId(req.user!.id);
    const snapshots = await prisma.diagram.findMany({
        where: { id: { in: ids }, ...member(user.id) },
        select: { id: true, elements: true, connections: true },
    });
    res.set("Cache-Control", "private, no-store").json(snapshots);
}));

router.put("/workspace/:id/star", asyncHandler<{ id: string }>(async (req, res) => {
    const { user } = req as AuthenticatedRequest;
    const viewer = await getUserFromSupabaseId(user!.id);
    if (typeof req.body?.starred !== "boolean") throw new CustomError("Provide a starred state", 400);
    const key = { userId: viewer.id, diagramId: req.params.id };
    await prisma.$transaction(async tx => {
        // A conditional insert keeps the authorization and write in one statement.
        if (req.body.starred) {
            const changed = await tx.$executeRaw`
                INSERT INTO "DiagramFavourite" ("userId", "diagramId")
                SELECT ${key.userId}, d.id FROM "Diagram" d WHERE d.id = ${key.diagramId}
                AND (d."userId" = ${key.userId} OR EXISTS (
                    SELECT 1 FROM "Collaboration" c WHERE c."diagramId" = d.id AND c."userId" = ${key.userId}
                )) ON CONFLICT ("userId", "diagramId") DO NOTHING
            `;
            if (!changed && !await tx.diagram.count({ where: { id: key.diagramId, ...member(key.userId) } })) {
                throw new CustomError("Diagram not found", 404);
            }
        } else {
            await tx.diagramFavourite.deleteMany({ where: key });
        }
    });
    res.sendStatus(204);
}));

router.patch("/workspace/:id/title", asyncHandler<{ id: string }>(async (req, res) => {
    const { user } = req as AuthenticatedRequest;
    const editor = await getUserFromSupabaseId(user!.id);
    const title = typeof req.body?.title === "string" ? req.body.title.trim() : "";
    if (!title || title.length > 120) throw new CustomError("Use a title between 1 and 120 characters", 400);
    const [updated] = await prisma.diagram.updateManyAndReturn({
        where: { id: req.params.id, OR: [
            { userId: editor.id }, { collaborators: { some: { userId: editor.id, accessLevel: "EDIT" } } },
        ] },
        data: { title },
        select: { id: true, title: true, updatedAt: true },
    });
    if (!updated) {
        await DiagramService.getDiagram(user!.id, req.params.id);
        throw new CustomError("You don't have permission to rename this diagram", 403);
    }
    res.json(updated);
}));

router.post("/workspace/:id/duplicate", asyncHandler<{ id: string }>(async (req, res) => {
    const { user } = req as AuthenticatedRequest;
    const source = await DiagramService.getDiagram(user!.id, req.params.id);
    if (source.accessLevel === "VIEW") throw new CustomError("You don't have permission to duplicate this diagram", 403);
    const owner = await getUserFromSupabaseId(user!.id);
    const copy = await prisma.diagram.create({
        data: {
            userId: owner.id, title: `${source.title.slice(0, 113)} (copy)`,
            elements: (source.elements ?? []) as Prisma.InputJsonValue,
            connections: (source.connections ?? []) as Prisma.InputJsonValue,
        },
        select: { id: true },
    });
    res.status(201).json(copy);
}));

type CollaborationLifecycle = { coordinator: MutationCoordinator; revoke: (id: string, actor?: string) => void };

router.delete("/workspace/:id", asyncHandler<{ id: string }>(async (req, res) => {
    const { user } = req as AuthenticatedRequest;
    const owner = await getUserFromSupabaseId(user!.id);
    const id = req.params.id;
    const live = req.app.locals.collaboration as CollaborationLifecycle | undefined;
    const remove = async () => {
        await prisma.$transaction(async tx => {
            const removed = await tx.diagram.deleteMany({ where: { id, userId: owner.id } });
            if (!removed.count) throw new CustomError("Owned diagram not found", 404);
            await tx.collabInvitation.deleteMany({ where: { diagramId: id } });
        });
        live?.revoke(id);
        await live?.coordinator.delete(id).catch(() => console.error("Could not purge deleted live diagram"));
    };
    if (live) await live.coordinator.lifecycle(id, remove);
    else await remove();
    res.sendStatus(204);
}));

router.delete("/workspace/:id/membership", asyncHandler<{ id: string }>(async (req, res) => {
    const { user } = req as AuthenticatedRequest;
    const viewer = await getUserFromSupabaseId(user!.id);
    const id = req.params.id;
    const live = req.app.locals.collaboration as CollaborationLifecycle | undefined;
    const remove = async () => {
        await prisma.$transaction(async tx => {
            const key = { userId: viewer.id, diagramId: id };
            await tx.$queryRaw`SELECT id FROM "Diagram" WHERE id = ${id} FOR UPDATE`;
            await tx.collabInvitation.deleteMany({ where: key });
            await tx.collaboration.deleteMany({ where: key });
            await tx.diagramFavourite.deleteMany({ where: key });
        });
        live?.revoke(id, viewer.id);
    };
    if (live) await live.coordinator.lifecycle(id, remove);
    else await remove();
    res.sendStatus(204);
}));

export default router;

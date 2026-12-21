import {Router} from "express";
import authMiddleware from "../middleware.ts/auth.middleware";
import CollabInviteController from "../controllers/collabInvite.controller";
import asyncHandler from "express-async-handler";
import type { AuthenticatedRequest } from "../types";
import { getUserFromSupabaseId } from "../utils/getUserFromSupabaseId";
import prisma from "../utils/prismaClient";

const router = Router();

router.post('/invite', authMiddleware, CollabInviteController.createInvite);
router.get('/all-user-invitations', authMiddleware, CollabInviteController.getAllUserInvitations);
router.get('/filter-user-invitations', authMiddleware, CollabInviteController.getUserInvitationsByStatus);
router.get('/count', authMiddleware, CollabInviteController.getUserInvitationsCount);
router.patch('/update-invitation-status', authMiddleware, CollabInviteController.updateInvitationStatus);
router.patch('/notifications/read', authMiddleware, asyncHandler(async (req: AuthenticatedRequest, res) => {
    const user = await getUserFromSupabaseId(req.user!.id);
    const id: unknown = req.body?.id;
    if (id !== undefined && (typeof id !== "string" || id.length > 100)) {
        res.status(400).json({ error: "Invalid notification ID" });
        return;
    }
    await prisma.collabInvitation.updateMany({
        where: { userId: user.id, readAt: null, ...(typeof id === "string" ? { id } : {}) },
        data: { readAt: new Date() },
    });
    res.sendStatus(204);
}));
export default router;

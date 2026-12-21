import {Router} from 'express';
import UserController from '../controllers/user.controller';
import authMiddleware from '../middleware.ts/auth.middleware';
import asyncHandler from 'express-async-handler';
import type { AuthenticatedRequest } from '../types';
import prisma from '../utils/prismaClient';
const router = Router();

router.post('/create', authMiddleware, UserController.create);
router.get('/profile', authMiddleware, asyncHandler(async (req: AuthenticatedRequest, res) => {
    const profile = await prisma.user.findUnique({
        where: { supabaseId: req.user!.id }, select: { name: true, email: true },
    });
    if (!profile) { res.status(404).json({ error: "Workspace profile not found" }); return; }
    res.json(profile);
}));
router.patch('/profile', authMiddleware, asyncHandler(async (req: AuthenticatedRequest, res) => {
    const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
    if (!name || name.length > 100) {
        res.status(400).json({ error: "Use a display name between 1 and 100 characters" });
        return;
    }
    const [profile] = await prisma.user.updateManyAndReturn({
        where: { supabaseId: req.user!.id }, data: { name }, select: { name: true, email: true },
    });
    if (!profile) { res.status(404).json({ error: "Workspace profile not found" }); return; }
    res.json(profile);
}));

export default router;

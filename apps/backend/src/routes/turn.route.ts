import {Router} from 'express';
import TurnController from '../controllers/turn.controller';

import authMiddleware from "../middleware.ts/auth.middleware";

const router = Router();

router.get('/get-credentials', authMiddleware, TurnController.getTurnCredentials);

export default router;
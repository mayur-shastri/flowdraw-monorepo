import { Router } from "express";
import asyncHandler from "express-async-handler";
import authMiddleware from "../middleware.ts/auth.middleware";
import type { AuthenticatedRequest } from "../types";
import { getUserFromSupabaseId } from "../utils/getUserFromSupabaseId";
import { CollaborationError, MutationCoordinator } from "./coordinator";
import { isRevision } from "./socket";

export function collaborationRouter(coordinator: MutationCoordinator) {
  const router = Router();
  router.patch("/:id/update", authMiddleware, (_request, response) => {
    response.status(410).json({ error: "Update FlowDraw to save this diagram." });
  });
  router.post("/:id/save", authMiddleware, asyncHandler(async (request, response) => {
    const req = request as AuthenticatedRequest;
    if (!isRevision(req.body) || "elements" in req.body || "connections" in req.body) {
      response.status(400).json({ error: "A live revision is required." });
      return;
    }
    const actor = await getUserFromSupabaseId(req.user!.id);
    try {
      const saved = await coordinator.save(actor.id, request.params.id as string, req.body);
      response.json(saved);
    } catch (error) {
      const known = error instanceof CollaborationError ? error : undefined;
      response.status(known?.code === "forbidden" ? 403 : known?.code === "conflict" ? 409 :
        known?.code === "invalid" ? 422 : 503)
        .json({ error: known?.message ?? "The diagram could not be saved." });
    }
  }));
  return router;
}

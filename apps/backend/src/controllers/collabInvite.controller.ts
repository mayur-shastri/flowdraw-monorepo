import expressAsyncHandler from "express-async-handler";
import { AuthenticatedRequest } from "../types";
import { Response } from "express";
import CollabInviteService from "../services/collabInvite.service";

import { z } from "zod";

const invitationInput = z.object({
    diagramId: z.string().min(1),
    email: z.string().trim().email(),
    access: z.enum(["VIEW", "EDIT"]),
});
const responseInput = z.object({ invitationId: z.string().min(1), accept: z.boolean() });

class CollabInviteController {

    static createInvite = expressAsyncHandler(async (req : AuthenticatedRequest, res : Response)=>{
        const inviter = req.user;
        const parsed = invitationInput.safeParse(req.body);
        if (!parsed.success) {
            res.status(400).json({ message: "Invalid invitation" });
            return;
        }
        const { diagramId, email, access } = parsed.data;
        if (!(await CollabInviteService.checkIfRequestedByOwner(inviter.id, diagramId))) {
            res.status(403).json({ message: "You are not authorized to invite" });
            return;
        }
        const invitation = await CollabInviteService.createInvite(inviter.id, diagramId, email, access);
        if(!invitation){
            res.status(400).json({message: "Failed to create the invitation"});
            return;
        }
        res.status(201).json({invitation, message: "Invitation Created Successfully"});
    });

    static getAllUserInvitations = expressAsyncHandler(async (req : AuthenticatedRequest, res : Response)=>{
        const user = req.user;
        if(!user){
            res.status(401).json({message: "You are not logged in"});
            return;
        }
        const invitations = await CollabInviteService.getAllUserInvitations(user.id);
        if(!invitations){
            res.status(400).json({message: "Failed to fetch the invitations"});
        }
        res.status(200).json({invitations, message: "Invitations fetched successfully"});
    });

    static getUserInvitationsByStatus = expressAsyncHandler(async (req : AuthenticatedRequest, res : Response)=>{
        const user = req.user;
        const status = req.query.status as string;
        if(!user){
            res.status(401).json({message: "You are not logged in"});
            return;
        }
        const invitations = await CollabInviteService.getUserInvitationsByStatus(user.id, status);
        if(!invitations){
            res.status(400).json({message: "Failed to fetch the invitations"});
        }
        res.status(200).json({invitations, message: "Invitations fetched successfully"});
    });

    static getUserInvitationsCount = expressAsyncHandler(async (req : AuthenticatedRequest, res : Response)=>{
        const user = req.user;
        if(!user){
            res.status(401).json({message: "You are not logged in"});
            return;
        }
        const counts = await CollabInviteService.getUserInvitationsCount(user.id);
        res.status(200).json({counts, message: "Invitations count fetched successfully"});
    });

    static updateInvitationStatus = expressAsyncHandler(async (req : AuthenticatedRequest, res : Response)=>{
        const user = req.user;
        const parsed = responseInput.safeParse(req.body);
        if(!user){
            res.status(401).json({message: "You are not logged in"});
            return;
        }
        if (!parsed.success) {
            res.status(400).json({ message: "Invalid invitation response" });
            return;
        }
        const { invitationId, accept } = parsed.data;
        const updatedInvitation = await CollabInviteService.updateInvitationStatus(user.id, invitationId, accept);
        if(!updatedInvitation){
            res.status(400).json({message: "Failed to accept the invitation"});
            return;
        }
        res.status(200).json({message: "Invitation updated successfully", updatedInvitation});
    });

};

export default CollabInviteController;
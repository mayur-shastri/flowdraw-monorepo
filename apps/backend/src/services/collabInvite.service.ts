import { getUserFromSupabaseId } from "../utils/getUserFromSupabaseId";
import prisma from "../utils/prismaClient";
import DiagramService from "./diagram.service";
import { CustomError } from "../utils/CustomError";

class CollabInviteService {
    static checkIfRequestedByOwner = async (inviterSupabaseId: string, diagramId: string) => {
        const diagram = await DiagramService.getDiagram(inviterSupabaseId, diagramId);
        return diagram.accessLevel === "OWNER";
    };

    static createInvite = async (
        inviterId: string,
        diagramId: string,
        email: string,
        access: string) => {
        if (!inviterId || !diagramId || !email || !access) {
            throw new Error("Could not send the invite");
        }

        if (access !== "VIEW" && access != "EDIT") {
            throw new Error("Invalid level of access provided");
        }

        const address = email.trim();
        const exactMatch = await prisma.user.findUnique({
            where: { email: address },
            select: { id: true },
        });
        const matches = exactMatch ? [exactMatch] : await prisma.user.findMany({
            where: { email: { equals: address, mode: "insensitive" } },
            select: { id: true },
            take: 2,
        });
        if (matches.length > 1) {
            throw new CustomError("Multiple accounts match that email. Use the exact email from the recipient's FlowDraw account.", 409);
        }
        const [invitee] = matches;
        if (!invitee) {
            throw new CustomError("No FlowDraw account matches this email. Ask the recipient to sign in to FlowDraw first.", 404);
        }

        const inviter = await getUserFromSupabaseId(inviterId);

        const existingInvite = await prisma.collabInvitation.findFirst({
            where: {
                ownerId: inviter.id,
                diagramId,
                userId: invitee.id,
                accessLevel: access === 'VIEW' ? "VIEW" : "EDIT"
            }
        });

        const existingInviteDate = existingInvite?.createdAt;
        const sevenDays = 7 * 24 * 60 * 60 * 1000;
        if (existingInvite &&
            existingInviteDate &&
            new Date(existingInviteDate).getTime() + sevenDays > Date.now() &&
            existingInvite.status === "PENDING") {
            throw new CustomError("An invite has already been sent", 409);
        }

        const now = new Date();

        const invite = prisma.collabInvitation.create({
            data: {
                ownerId: inviter.id,
                diagramId,
                userId: invitee.id,
                createdAt: now,
                accessLevel: access === 'VIEW' ? "VIEW" : "EDIT"
            }
        });

        return invite;

    };

    static getAllUserInvitations = async (userSupabaseId: string) => {

        const user = await getUserFromSupabaseId(userSupabaseId);

        // Fetch invitations with only ids and relevant fields
        const invitations = await prisma.collabInvitation.findMany({
            where: {
                userId: user.id
            },
            select: {
                id: true,
                ownerId: true,
                diagramId: true,
                createdAt: true,
                accessLevel: true,
                status: true
            }
        });

        // Fetch all unique ownerIds and diagramIds
        const ownerIds = [...new Set(invitations.map(invite => invite.ownerId))];
        const diagramIds = [...new Set(invitations.map(invite => invite.diagramId))];

        // Fetch all owners in one query
        const owners = await prisma.user.findMany({
            where: {
                id: { in: ownerIds }
            },
            select: {
                id: true,
                name: true,
                email: true
            }
        });

        // Fetch all diagrams in one query
        const diagrams = await prisma.diagram.findMany({
            where: {
                id: { in: diagramIds }
            },
            select: {
                id: true,
                title: true,
                collaborators: { select: { userId: true } },
            }
        });

        // Map ownerId and diagramId to their info
        const ownerMap = new Map(owners.map(owner => [owner.id, { name: owner.name, email: owner.email }]));
        const diagramMap = new Map(diagrams.map(diagram => [
            diagram.id,
            {
                id: diagram.id,
                title: diagram.title,
                collaboratorsCount: diagram.collaborators.length
            }
        ]));

        // Map to summary format
        return invitations.map(invite => {
            const diagram = diagramMap.get(invite.diagramId) || { id: null, title: null, collaboratorsCount: 0 };
            return {
                id: invite.id,
                inviter: ownerMap.get(invite.ownerId) || { name: null, email: null },
                diagram: {
                    id: diagram.id,
                    title: diagram.title
                },
                collaborators: diagram.collaboratorsCount,
                invitedAt: invite.createdAt.toISOString(),
                expiresAt: null, // Not present in schema
                accessLevel: invite.accessLevel,
                status: invite.status
            };
        });
    };

    static getUserInvitationsByStatus = async (userSupabaseId: string, status: string) => {

        const user = await getUserFromSupabaseId(userSupabaseId);

        // Fetch invitations with only ids and relevant fields
        const invitations = await prisma.collabInvitation.findMany({
            where: {
                userId: user.id,
                status: status === 'PENDING' ? 'PENDING' : (status === 'ACCEPTED' ? 'ACCEPTED' : 'REJECTED')
            },
            select: {
                id: true,
                ownerId: true,
                diagramId: true,
                createdAt: true,
                accessLevel: true,
                status: true
            }
        });

        // Fetch all unique ownerIds and diagramIds
        const ownerIds = [...new Set(invitations.map(invite => invite.ownerId))];
        const diagramIds = [...new Set(invitations.map(invite => invite.diagramId))];

        // Fetch all owners in one query
        const owners = await prisma.user.findMany({
            where: {
                id: { in: ownerIds }
            },
            select: {
                id: true,
                name: true,
                email: true
            }
        });

        // Fetch all diagrams in one query
        const diagrams = await prisma.diagram.findMany({
            where: {
                id: { in: diagramIds }
            },
            select: {
                id: true,
                title: true,
                collaborators: { select: { userId: true } },
            }
        });

        // Map ownerId and diagramId to their info
        const ownerMap = new Map(owners.map(owner => [owner.id, { name: owner.name, email: owner.email }]));
        const diagramMap = new Map(diagrams.map(diagram => [
            diagram.id,
            {
                id: diagram.id,
                title: diagram.title,
                collaboratorsCount: diagram.collaborators.length
            }
        ]));

        // Map to summary format
        return invitations.map(invite => {
            const diagram = diagramMap.get(invite.diagramId) || { id: null, title: null, collaboratorsCount: 0 };
            return {
                id: invite.id,
                inviter: ownerMap.get(invite.ownerId) || { name: null, email: null },
                diagram: {
                    id: diagram.id,
                    title: diagram.title
                },
                collaborators: diagram.collaboratorsCount,
                invitedAt: invite.createdAt.toISOString(),
                expiresAt: null, // Not present in schema
                accessLevel: invite.accessLevel,
                status: invite.status
            };
        });
    };

    static countByStatus = async (userId: string, status: string) => {
        return await prisma.collabInvitation.count({
            where: {
                userId: userId,
                status: status === 'PENDING' ? 'PENDING' : (status === 'ACCEPTED' ? 'ACCEPTED' : 'REJECTED')
            }
        });
    };

    static getUserInvitationsCount = async (userSupabaseId: string) => {
        const user = await getUserFromSupabaseId(userSupabaseId);
        const countAll = await prisma.collabInvitation.count({
            where: {
                userId: user.id
            }
        });

        const countPending = await this.countByStatus(user.id, "PENDING");
        const countAccepted = await this.countByStatus(user.id, "ACCEPTED");
        const countRejected = await this.countByStatus(user.id, "REJECTED");

        return { countAll, countPending, countAccepted, countRejected };
    };

    static updateInvitationStatus = async (userSupabaseId: string, invitationId: string, accept: boolean) => {
        const user = await getUserFromSupabaseId(userSupabaseId);
        return prisma.$transaction(async (transaction) => {
            const invitation = await transaction.collabInvitation.findFirst({
                where: { id: invitationId, userId: user.id },
            });
            if (!invitation) throw new CustomError("Invitation not found", 404);

            const status = accept ? "ACCEPTED" : "REJECTED";
            const { count } = await transaction.collabInvitation.updateMany({
                where: { id: invitationId, userId: user.id, status: "PENDING" },
                data: { status },
            });
            if (!count) {
                const current = await transaction.collabInvitation.findUnique({ where: { id: invitationId } });
                if (current?.status === status) return current;
                throw new CustomError("Invitation has already been answered", 409);
            }

            if (accept) {
                const membership = { diagramId: invitation.diagramId, userId: user.id };
                await transaction.collaboration.upsert({
                    where: { userId_diagramId: membership },
                    create: { ...membership, accessLevel: invitation.accessLevel },
                    update: invitation.accessLevel === "EDIT" ? { accessLevel: "EDIT" } : {},
                });
            }
            return { ...invitation, status };
        });
    };

}

export default CollabInviteService;

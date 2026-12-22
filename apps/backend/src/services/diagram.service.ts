import { getUserFromSupabaseId } from "../utils/getUserFromSupabaseId";
import prisma from "../utils/prismaClient";
import { CustomError } from "../utils/CustomError";
import { decodeDiagram, introducedIssues, preservesUnsupportedRecords, validateSnapshotFields, type DiagramAccess, type JsonObject } from "@flowdraw/core";

async function findAccessibleDiagram(userId: string, diagramId: string) {
    const result = await prisma.diagram.findFirst({
        where: {
            id: diagramId,
            OR: [{ userId }, { collaborators: { some: { userId } } }],
        },
        include: {
            collaborators: { where: { userId }, select: { accessLevel: true } },
        },
    });
    if (!result) throw new CustomError("Diagram not found", 404);

    const { collaborators, ...diagram } = result;
    const accessLevel: DiagramAccess = diagram.userId === userId ? "OWNER" : collaborators[0].accessLevel;
    return { ...diagram, accessLevel };
}

class DiagramService {

    static create = async (userSupabaseId: string) => {
        const user = await getUserFromSupabaseId(userSupabaseId);
        const now = new Date();
        const id = crypto.randomUUID().slice(0, 8);
        const title = `Untitled_Diagram_${id}`;
        const diagram = await prisma.diagram.create({
            data: {
                title: title,
                userId: user.id,
                createdAt: now,
                updatedAt: now,
                elements: [],
                connections: []
            }
        });

        return diagram;

    };

    static getDiagram = async (userSupabaseId: string, diagramId: string) => {
        const user = await getUserFromSupabaseId(userSupabaseId);
        return findAccessibleDiagram(user.id, diagramId);
    };

    static getUserDiagrams = async (userSupabaseId: string) => {

        const user = await getUserFromSupabaseId(userSupabaseId);

        const userDiagrams = await prisma.diagram.findMany({
            where: {
                userId: user.id
            },
            select: {
                id: true,
                title: true,
                createdAt: true,
                updatedAt: true,
            },
            orderBy: {
                createdAt: 'desc'
            }
        });

        return userDiagrams;

    };

    static getUserCollaborations = async (userSupabaseId: string) => {

        const user = await getUserFromSupabaseId(userSupabaseId);

        const userCollaborations = await prisma.diagram.findMany({
            where: {
                collaborators: {
                    some: {
                        userId: user.id
                    }
                }
            },
            select: {
                id: true,
                title: true,
                createdAt: true,
                updatedAt: true,
            },
            orderBy: {
                createdAt: 'desc'
            }
        });

        return userCollaborations;

    };

    static updateDiagram = async (
        userSupabaseId: string,
        diagramId: string,
        elements: JsonObject[],
        connections: JsonObject[],
        title: string,
    ) => {
        const user = await getUserFromSupabaseId(userSupabaseId);
        const stored = await findAccessibleDiagram(user.id, diagramId);
        if (stored.accessLevel === "VIEW") throw new CustomError("You do not have permission to save this diagram", 403);
        if (!preservesUnsupportedRecords(stored.elements, stored.connections, elements, connections)) {
            throw new CustomError("Save would remove or change unsupported diagram records", 409);
        }
        const before = decodeDiagram(stored).document;
        const candidate = decodeDiagram({ title, elements, connections });
        const issues = [
            ...validateSnapshotFields(stored.elements, stored.connections, elements, connections),
            ...candidate.diagnostics,
            ...introducedIssues(before, candidate.document),
        ];
        if (issues.length) throw new CustomError(issues[0].message, 422);
        const [diagram] = await prisma.diagram.updateManyAndReturn({
            where: {
                id: diagramId,
                updatedAt: stored.updatedAt,
                OR: [
                    { userId: user.id },
                    { collaborators: { some: { userId: user.id, accessLevel: "EDIT" } } },
                ],
            },
            data: { elements, connections, title },
        });
        if (diagram) return diagram;
        const current = await findAccessibleDiagram(user.id, diagramId);
        if (current.accessLevel === "VIEW") throw new CustomError("You do not have permission to save this diagram", 403);
        throw new CustomError("The diagram changed during the save. Retry with the latest state.", 409);
    };

};

export default DiagramService;

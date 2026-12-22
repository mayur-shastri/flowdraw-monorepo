import { decodeDiagram, encodeDiagram, parseSnapshotWrite, preservesUnsupportedRecords, type SavedRevision } from "@flowdraw/core";
import type { Prisma } from "../../generated/prisma";
import prisma from "../utils/prismaClient";
import type { CollaborationRepository } from "./coordinator";
import { CollaborationError } from "./coordinator";

export const collaborationRepository: CollaborationRepository = {
  async read(actor, id) {
    const row = await prisma.diagram.findFirst({
      where: { id, OR: [{ userId: actor }, { collaborators: { some: { userId: actor } } }] },
      select: { userId: true, title: true, savedGeneration: true, savedRevision: true, savedToken: true,
        savedAt: true, savedBy: true, collaborators: { where: { userId: actor }, select: { accessLevel: true } } },
    });
    if (!row) return null;
    const role = row.userId === actor ? "OWNER" : row.collaborators[0].accessLevel;
    const saved: SavedRevision | null = row.savedGeneration && row.savedRevision !== null &&
      row.savedToken && row.savedAt && row.savedBy ? { generation: row.savedGeneration,
        revision: row.savedRevision, token: row.savedToken, savedAt: row.savedAt.toISOString(), savedBy: row.savedBy } : null;
    return { role, title: row.title, saved, async load() {
      const document = await prisma.diagram.findUnique({ where: { id }, select: { elements: true, connections: true } });
      if (!document) throw new CollaborationError("forbidden", "Diagram access denied.");
      const decoded = decodeDiagram({ ...document, title: row.title });
      return decoded.document;
    } };
  },
  async write(actor, id, snapshot, saved) {
    const stored = await prisma.diagram.findUnique({ where: { id },
      select: { elements: true, connections: true, savedToken: true } });
    if (!stored) return false;
    const serialized = encodeDiagram(snapshot.document);
    const encoded = parseSnapshotWrite({ updatedTitle: serialized.title, updatedElements: serialized.elements,
      updatedConnections: serialized.connections });
    if (!encoded || !preservesUnsupportedRecords(stored.elements, stored.connections, encoded.elements, encoded.connections)) {
      throw new CollaborationError("invalid", "Saving would remove unsupported diagram records.");
    }
    const result = await prisma.diagram.updateMany({
      where: { id, savedToken: stored.savedToken, OR: [
        { userId: actor }, { collaborators: { some: { userId: actor, accessLevel: "EDIT" } } },
      ] },
      data: { elements: encoded.elements as Prisma.InputJsonValue,
        connections: encoded.connections as Prisma.InputJsonValue, savedGeneration: saved.generation,
        savedRevision: saved.revision, savedToken: saved.token, savedAt: new Date(saved.savedAt), savedBy: saved.savedBy },
    });
    return result.count === 1;
  },
};

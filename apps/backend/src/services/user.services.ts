import type { User } from "@supabase/supabase-js";
import { Prisma } from "../../generated/prisma";
import prisma from "../utils/prismaClient";
import { CustomError } from "../utils/CustomError";

export default class UserService {
    static async createUser(identity: User) {
        const existing = await prisma.user.findUnique({ where: { supabaseId: identity.id } });
        if (existing) return existing;
        if (!identity.email || !identity.email_confirmed_at) {
            throw new CustomError("A confirmed email address is required", 403);
        }
        const name = identity.user_metadata.name;
        try {
            return await prisma.user.create({
                data: {
                    supabaseId: identity.id,
                    name: typeof name === "string" ? name.trim().slice(0, 100) : null,
                    email: identity.email,
                },
            });
        } catch (error) {
            if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2002") throw error;
            // Concurrent callbacks for this identity can reuse the row. A matching email
            // from a different identity must never grant access to an existing account.
            const concurrent = await prisma.user.findUnique({ where: { supabaseId: identity.id } });
            if (concurrent) return concurrent;
            throw new CustomError("This identity couldn't be connected to a workspace", 409);
        }
    }
}

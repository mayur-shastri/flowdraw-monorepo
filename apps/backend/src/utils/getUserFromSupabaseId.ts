import prisma from "./prismaClient";
import { CustomError } from "./CustomError";

export const getUserFromSupabaseId = async (supabaseId: string) => {
    if (!supabaseId) {
        throw new Error("Invalid Supabase ID");
    }

    const user = await prisma.user.findUnique({
        where: {
            supabaseId
        }
    });

    if (!user) {
        throw new CustomError("User not found", 404);
    }

    return user;
};

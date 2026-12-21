import { Response } from "express";
import UserService from "../services/user.services";
import expressAsyncHandler from "express-async-handler";
import { AuthenticatedRequest } from "../types";

export default class UserController {
    static create = expressAsyncHandler(async (req: AuthenticatedRequest, res: Response) => {
        if (!req.user) {
            res.status(401).json({ error: "Unauthorized" });
            return;
        }
        const createdUser = await UserService.createUser(req.user);
        res.status(201).json({ createdUser, message: "Signed in successfully" });
    });
}

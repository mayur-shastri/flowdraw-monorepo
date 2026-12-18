import type { ErrorRequestHandler } from "express";

export const errorMiddleware: ErrorRequestHandler = (error, _request, response, _next) => {
    const status = error.statusCode || error.status || 500;
    response.status(status).json({ error: status < 500 ? error.message : "Something went wrong" });
};

import { Request, Response, NextFunction } from "express";
import { ZodError } from "zod";
import { Prisma } from "@prisma/client";
import ApiError from "../lib/ApiError";
import { logger } from "../lib/logger";

interface HttpError extends Error {
    statusCode?: number;
    status?: number;
    type?: string;
}

const JWT_ERROR_NAMES = new Set(["JsonWebTokenError", "TokenExpiredError", "NotBeforeError"]);

const sendError = (res: Response, statusCode: number, message: string) =>
    res.status(statusCode).json({
        success: false,
        statusCode,
        message,
        error: { message },
    });

/** Maps errors thrown by libraries to a client-safe status and message. */
function classify(err: HttpError): { statusCode: number; message: string } | null {
    // Malformed JSON body (thrown by express.json)
    if (err.type === "entity.parse.failed") {
        return { statusCode: 400, message: "Malformed JSON in request body" };
    }

    // Invalid or expired JWT that reached a handler without a try/catch
    if (JWT_ERROR_NAMES.has(err.name)) {
        return { statusCode: 401, message: "Invalid or expired token" };
    }

    if (err instanceof Prisma.PrismaClientKnownRequestError) {
        switch (err.code) {
            case "P2025":
                return { statusCode: 404, message: "Resource not found" };
            case "P2002":
                return { statusCode: 409, message: "A record with this value already exists" };
            case "P2003":
                return { statusCode: 400, message: "A related record does not exist" };
        }
    }

    return null;
}

function ErrorHandlerMiddleware(err: HttpError, req: Request, res: Response, _next: NextFunction): any {
    if (err instanceof ZodError || err.name === "ZodError") {
        const validationMessage =
            (err as any).issues?.map((issue: any) => `${issue.path.join('.')}: ${issue.message}`).join(', ') ||
            "Validation Error";
        return sendError(res, 400, validationMessage);
    }

    const known = classify(err);
    let statusCode = known?.statusCode ?? err.statusCode ?? err.status ?? 500;
    if (!Number.isInteger(statusCode) || statusCode < 400 || statusCode > 599) statusCode = 500;

    const logContext = { err, method: req.method, path: req.originalUrl, statusCode };

    if (statusCode >= 500) {
        logger.error(logContext, "Request failed with a server error");
    } else {
        logger.debug(logContext, "Request failed with a client error");
    }

    // 4xx messages describe the client's mistake and are safe to return.
    // 5xx messages are only returned when we wrote them ourselves (ApiError);
    // anything else may contain internals (SQL, stack details, hostnames).
    let message: string;
    if (known) {
        message = known.message;
    } else if (statusCode < 500 || err instanceof ApiError) {
        message = err.message || "Request failed";
    } else if (process.env.NODE_ENV === "development") {
        message = err.message || "Internal Server Error";
    } else {
        message = "Internal Server Error";
    }

    return sendError(res, statusCode, message);
}

/** JSON 404 for unmatched routes (instead of Express's HTML page). */
export function notFoundHandler(req: Request, res: Response) {
    sendError(res, 404, `Route not found: ${req.method} ${req.path}`);
}

export default ErrorHandlerMiddleware;

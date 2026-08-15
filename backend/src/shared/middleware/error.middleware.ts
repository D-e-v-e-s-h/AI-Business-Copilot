import type { ErrorRequestHandler } from "express";

import { AppError } from "../errors/app-error.js";
import { ERROR_CODES } from "../errors/error-codes.js";

export const errorMiddleware: ErrorRequestHandler = (error, _request, response, next) => {
  if (response.headersSent) {
    next(error);
    return;
  }

  if (error instanceof AppError && error.isOperational) {
    response.status(error.statusCode).json({
      success: false,
      message: error.message,
      error: {
        code: error.code
      }
    });
    return;
  }

  console.error("Unexpected application error.");

  response.status(500).json({
    success: false,
    message: "An unexpected error occurred.",
    error: {
      code: ERROR_CODES.INTERNAL_SERVER_ERROR
    }
  });
};

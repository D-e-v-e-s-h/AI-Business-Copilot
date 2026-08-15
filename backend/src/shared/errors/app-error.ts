import {
  ERROR_CODE_BY_STATUS,
  type ErrorCode,
  type ErrorStatusCode
} from "./error-codes.js";

export class AppError extends Error {
  public readonly isOperational = true;

  public readonly code: ErrorCode;

  public readonly statusCode: ErrorStatusCode;

  public constructor(message: string, statusCode: ErrorStatusCode, code = ERROR_CODE_BY_STATUS[statusCode]) {
    super(message);
    this.name = "AppError";
    this.statusCode = statusCode;
    this.code = code;

    Error.captureStackTrace?.(this, AppError);
  }
}

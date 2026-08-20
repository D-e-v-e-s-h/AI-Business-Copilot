import {
  ERROR_CODE_BY_STATUS,
  type ErrorCode,
  type ErrorStatusCode
} from "./error-codes.js";

export class AppError extends Error {
  public readonly isOperational = true;

  public readonly code: ErrorCode;

  public readonly statusCode: ErrorStatusCode;

  public readonly fields?: Readonly<Record<string, string>>;

  public constructor(
    message: string,
    statusCode: ErrorStatusCode,
    code = ERROR_CODE_BY_STATUS[statusCode],
    fields?: Readonly<Record<string, string>>
  ) {
    super(message);
    this.name = "AppError";
    this.statusCode = statusCode;
    this.code = code;
    this.fields = fields;

    Error.captureStackTrace?.(this, AppError);
  }
}

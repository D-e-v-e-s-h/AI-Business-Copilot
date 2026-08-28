export const ERROR_CODES = {
  VALIDATION_ERROR: "VALIDATION_ERROR",
  UNAUTHORIZED: "UNAUTHORIZED",
  FORBIDDEN: "FORBIDDEN",
  NOT_FOUND: "NOT_FOUND",
  CONFLICT: "CONFLICT",
  // Milestone 29. The one amendment to the frozen Chapter 9 / Excalidraw error
  // tables, made by explicit decision (D1) and recorded on the canvas before
  // implementation: rate limiting has no status to answer with otherwise, and
  // Milestone 17's precedent is that a status absent from the frozen table must
  // not be invented at the edge (413 was folded into 400 for exactly that reason).
  RATE_LIMITED: "RATE_LIMITED",
  INTERNAL_SERVER_ERROR: "INTERNAL_SERVER_ERROR"
} as const;

export type ErrorCode = (typeof ERROR_CODES)[keyof typeof ERROR_CODES];

export type ErrorStatusCode = 400 | 401 | 403 | 404 | 409 | 429 | 500;

export const ERROR_CODE_BY_STATUS: Readonly<Record<ErrorStatusCode, ErrorCode>> = {
  400: ERROR_CODES.VALIDATION_ERROR,
  401: ERROR_CODES.UNAUTHORIZED,
  403: ERROR_CODES.FORBIDDEN,
  404: ERROR_CODES.NOT_FOUND,
  409: ERROR_CODES.CONFLICT,
  429: ERROR_CODES.RATE_LIMITED,
  500: ERROR_CODES.INTERNAL_SERVER_ERROR
};

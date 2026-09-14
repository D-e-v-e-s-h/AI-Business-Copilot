/**
 * The frozen Chapter 9 response envelope. Every backend response is one of
 * these two shapes, with a single documented exception: `GET /api/reports/:id`
 * returns a binary `application/pdf` body. Its *error* responses still use the
 * envelope.
 */

export interface ApiSuccessResponse<TData> {
  success: true;
  message: string;
  data: TData;
}

/**
 * Pagination metadata, present on list endpoints alongside `data`.
 * `GET /api/notifications` additionally returns `unreadCount` at the top level.
 */
export interface ApiPagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface ApiPaginatedResponse<TItem> extends ApiSuccessResponse<TItem[]> {
  pagination: ApiPagination;
}

/**
 * The frozen error-code table, plus the two codes added after Chapters 1-9 were
 * frozen and recorded on the canvas before implementation: RATE_LIMITED
 * (Milestone 29) and GATEWAY_TIMEOUT (Milestone 37, reachable from the chat
 * send-message route only).
 */
export const API_ERROR_CODES = [
  "VALIDATION_ERROR",
  "UNAUTHORIZED",
  "FORBIDDEN",
  "NOT_FOUND",
  "CONFLICT",
  "RATE_LIMITED",
  "INTERNAL_SERVER_ERROR",
  "GATEWAY_TIMEOUT"
] as const;

export type ApiErrorCode = (typeof API_ERROR_CODES)[number];

export interface ApiErrorResponse {
  success: false;
  message: string;
  error: {
    /**
     * Widened beyond `ApiErrorCode` on purpose: a client must not crash on a
     * code the backend adds later. Compare against the union, fall back to the
     * raw string.
     */
    code: ApiErrorCode | (string & {});
    /** Present on VALIDATION_ERROR only: field name to message. */
    fields?: Record<string, string>;
  };
}

export type ApiResponse<TData> = ApiSuccessResponse<TData> | ApiErrorResponse;

/** Request/response correlation header accepted and echoed by the backend. */
export const REQUEST_ID_HEADER = "X-Request-Id";

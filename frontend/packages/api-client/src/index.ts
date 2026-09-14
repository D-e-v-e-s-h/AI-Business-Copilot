/**
 * Shared API client foundation.
 *
 * ARCHITECTURAL RULE (Architecture_Design.excalidraw): apps may depend on
 * packages; packages must never depend on apps. Nothing here imports from
 * apps/, and nothing here knows which app is calling it.
 */

export { createApiClient, DEFAULT_TIMEOUT_MS } from "./api-client";
export type { ApiClient, ApiClientConfig, QueryValue, RequestOptions } from "./api-client";
export { ApiError, CLIENT_ERROR_CODES, toApiError } from "./errors";
export { createRequestId, isValidRequestId } from "./request-id";
export { resolveToken, unconfiguredTokenProvider } from "./token-provider";
export type { TokenProvider } from "./token-provider";

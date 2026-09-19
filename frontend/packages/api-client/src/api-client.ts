import type { ApiSuccessResponse } from "@copilot/types";
import { REQUEST_ID_HEADER } from "@copilot/types";

import { ApiError, CLIENT_ERROR_CODES, toApiError } from "./errors";
import { createRequestId, isValidRequestId } from "./request-id";
import { resolveToken, unconfiguredTokenProvider, type TokenProvider } from "./token-provider";

/**
 * SHARED API CLIENT FLOW (Architecture_Design.excalidraw):
 *
 *   Feature Hook / Widget -> Feature API Module -> apiClient.request()
 *     - Resolve API Base URL
 *     - Get JWT from tokenProvider
 *     - Add Authorization Header
 *     - Add JSON Headers
 *     - Add Request ID
 *     - Apply Timeout
 *     - Parse Response
 *     - Normalize Errors
 *   -> Backend REST API
 *
 * Milestone 41 builds that transport and nothing above it: there are
 * deliberately no feature API modules (chatApi.sendMessage and friends) yet.
 */

export const DEFAULT_TIMEOUT_MS = 30_000;

export interface ApiClientConfig {
  /** Backend origin, e.g. http://localhost:5000. A trailing slash is fine. */
  baseUrl: string;
  /** Supplies the externally issued JWT. See token-provider.ts. */
  tokenProvider?: TokenProvider;
  /** Per-request deadline. The backend's own chat deadline is 60s. */
  timeoutMs?: number;
  /** Injectable for tests and non-browser hosts. */
  fetchImpl?: typeof fetch;
}

export type QueryValue = string | number | boolean | null | undefined;

export interface RequestOptions {
  method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  /** Serialised as JSON. Omitted entirely when undefined, so GET stays bodyless. */
  body?: unknown;
  query?: Record<string, QueryValue>;
  /**
   * "json" unwraps the frozen {success, message, data} envelope and returns
   * data. "envelope" returns the whole parsed envelope instead, which is how a
   * list endpoint's `pagination` block - and notifications' `unreadCount` -
   * survive the call; unwrapping to `data` discards them, and a pager cannot be
   * rendered from the page it is paging. "blob" is for the one binary endpoint
   * - GET /api/reports/:reportId returns application/pdf, not an envelope.
   * "raw" returns the Response.
   *
   * "json" remains the default, so every existing caller is unaffected.
   */
  expect?: "json" | "envelope" | "blob" | "raw";
  headers?: Record<string, string>;
  /** Caller cancellation, combined with the timeout rather than replacing it. */
  signal?: AbortSignal;
  timeoutMs?: number;
}

export interface ApiClient {
  readonly baseUrl: string;
  request<TData>(path: string, options?: RequestOptions & { expect?: "json" }): Promise<TData>;
  request<TEnvelope>(path: string, options: RequestOptions & { expect: "envelope" }): Promise<TEnvelope>;
  request(path: string, options: RequestOptions & { expect: "blob" }): Promise<Blob>;
  request(path: string, options: RequestOptions & { expect: "raw" }): Promise<Response>;
}

const buildUrl = (baseUrl: string, path: string, query: Record<string, QueryValue> | undefined): string => {
  const origin = baseUrl.replace(/\/+$/, "");
  const suffix = path.startsWith("/") ? path : `/${path}`;
  const url = new URL(`${origin}${suffix}`);

  if (query !== undefined) {
    for (const [key, value] of Object.entries(query)) {
      // An omitted filter and an explicitly empty one are different requests;
      // undefined/null mean "not sent", never "".
      if (value !== undefined && value !== null) {
        url.searchParams.set(key, String(value));
      }
    }
  }

  return url.toString();
};

export const createApiClient = (config: ApiClientConfig): ApiClient => {
  if (typeof config.baseUrl !== "string" || config.baseUrl.trim() === "") {
    throw new Error("createApiClient requires a baseUrl.");
  }

  const tokenProvider = config.tokenProvider ?? unconfiguredTokenProvider;
  const defaultTimeoutMs = config.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const fetchImpl = config.fetchImpl ?? globalThis.fetch;

  if (typeof fetchImpl !== "function") {
    throw new Error("No fetch implementation available. Pass fetchImpl explicitly.");
  }

  const request = async (path: string, options: RequestOptions = {}): Promise<unknown> => {
    const requestId = createRequestId();
    const timeoutMs = options.timeoutMs ?? defaultTimeoutMs;
    const url = buildUrl(config.baseUrl, path, options.query);

    const token = await resolveToken(tokenProvider);

    const headers = new Headers(options.headers);
    headers.set("Accept", "application/json");
    headers.set(REQUEST_ID_HEADER, requestId);

    if (token !== null) {
      headers.set("Authorization", `Bearer ${token}`);
    }

    const hasBody = options.body !== undefined;

    if (hasBody) {
      headers.set("Content-Type", "application/json");
    }

    // The timeout is a separate controller combined with the caller's signal,
    // so a caller-initiated abort and a deadline stay distinguishable in the
    // error that comes out.
    const timeoutController = new AbortController();
    const timeoutHandle = setTimeout(() => {
      timeoutController.abort();
    }, timeoutMs);

    const signals = [timeoutController.signal];

    if (options.signal !== undefined) {
      signals.push(options.signal);
    }

    let response: Response;

    try {
      response = await fetchImpl(url, {
        method: options.method ?? "GET",
        headers,
        body: hasBody ? JSON.stringify(options.body) : undefined,
        signal: AbortSignal.any(signals)
      });
    } catch (cause) {
      if (timeoutController.signal.aborted) {
        throw new ApiError({
          message: `Request timed out after ${timeoutMs}ms.`,
          code: CLIENT_ERROR_CODES.TIMEOUT,
          requestId,
          cause
        });
      }

      if (options.signal?.aborted === true) {
        throw new ApiError({
          message: "Request was cancelled.",
          code: CLIENT_ERROR_CODES.ABORTED,
          requestId,
          cause
        });
      }

      throw new ApiError({
        message: "The AI Business Copilot API could not be reached.",
        code: CLIENT_ERROR_CODES.NETWORK,
        requestId,
        cause
      });
    } finally {
      clearTimeout(timeoutHandle);
    }

    /**
     * The backend echoes the id it actually used, which is the one in its logs
     * — but the response is not necessarily the backend's. A proxy, a WAF or a
     * CDN error page can answer with an `X-Request-Id` of its own, and that
     * value is rendered to a person: `ApiError.requestId` reaches the widget's
     * "Reference:" line inside the customer's own page.
     *
     * So it is bounded here on the way in exactly as the backend's
     * `resolveRequestId` bounds it on the way out — same character class, same
     * length, and **replaced rather than sanitised or truncated**, because a
     * mangled id correlates nothing while the id this client generated at least
     * correlates this client's own view of the request.
     *
     * This sits above the `expect: "raw"` return, so every `ApiError` built
     * below carries a bounded id: the error envelope, the unparseable body and
     * the 2xx outside the success envelope alike.
     */
    const echoedRequestId = response.headers.get(REQUEST_ID_HEADER);
    const responseRequestId =
      echoedRequestId !== null && isValidRequestId(echoedRequestId) ? echoedRequestId : requestId;

    if (options.expect === "raw") {
      return response;
    }

    if (!response.ok) {
      let body: unknown = null;

      try {
        body = await response.json();
      } catch {
        // A non-JSON error body (a proxy's HTML page) is not a second failure;
        // toApiError reports the status on its own.
      }

      throw toApiError(response.status, body, responseRequestId);
    }

    if (options.expect === "blob") {
      return await response.blob();
    }

    if (response.status === 204) {
      return undefined;
    }

    let payload: unknown;

    try {
      payload = await response.json();
    } catch (cause) {
      throw new ApiError({
        message: "The API returned a response that could not be parsed as JSON.",
        code: CLIENT_ERROR_CODES.MALFORMED_RESPONSE,
        status: response.status,
        requestId: responseRequestId,
        cause
      });
    }

    const envelope = payload as Partial<ApiSuccessResponse<unknown>>;

    if (envelope === null || typeof envelope !== "object" || envelope.success !== true) {
      throw new ApiError({
        message: "The API returned a response outside the standard success envelope.",
        code: CLIENT_ERROR_CODES.MALFORMED_RESPONSE,
        status: response.status,
        requestId: responseRequestId
      });
    }

    // "envelope" keeps the pagination block and any sibling field the endpoint
    // adds; "json" unwraps to `data` as it always has.
    return options.expect === "envelope" ? envelope : envelope.data;
  };

  return {
    baseUrl: config.baseUrl,
    request: request as ApiClient["request"]
  };
};

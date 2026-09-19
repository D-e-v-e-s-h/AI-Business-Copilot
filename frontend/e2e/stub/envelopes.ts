import type { ApiErrorResponse, ApiPaginatedResponse, ApiSuccessResponse } from "@copilot/types";

/**
 * The frozen Chapter 9 response envelopes, typed against `@copilot/types` so the
 * stub cannot drift from the contract the real client parses.
 *
 * This mirrors `apps/dashboard/test/api-stub.ts`, one level further out: that
 * one replaces `globalThis.fetch` inside jsdom, this one answers a real socket
 * for a real browser. Both stub the *transport* and let the real
 * `@copilot/api-client` run — its envelope unwrapping, its `expect: "envelope"`
 * mode, its `toApiError` normalisation — so an assertion about a `RATE_LIMITED`
 * sentence is an assertion about a real `ApiError`.
 */

export interface StubResponse {
  status: number;
  /** Serialised as JSON unless `rawBody` is set. */
  body?: unknown;
  /** Sent verbatim, for the one case that must *not* parse as JSON. */
  rawBody?: string;
  contentType?: string;
  headers?: Record<string, string>;
}

export const ok = <TData>(data: TData, extra: Record<string, unknown> = {}): StubResponse => ({
  status: 200,
  body: { success: true, message: "OK", data, ...extra } satisfies ApiSuccessResponse<TData> &
    Record<string, unknown>
});

/**
 * A paginated envelope. `totalPages` is derived the way the backend derives it,
 * so a stub response cannot describe a page count that could not exist.
 */
export const paged = <TItem>(
  items: TItem[],
  { page, limit, total }: { page: number; limit: number; total: number },
  extra: Record<string, unknown> = {}
): StubResponse => {
  const envelope: ApiPaginatedResponse<TItem> = {
    success: true,
    message: "OK",
    data: items,
    pagination: { page, limit, total, totalPages: Math.max(Math.ceil(total / limit), 1) }
  };

  return { status: 200, body: { ...envelope, ...extra } };
};

export const fails = (
  status: number,
  code: string,
  message: string,
  extra: { fields?: Record<string, string>; headers?: Record<string, string> } = {}
): StubResponse => {
  const envelope: ApiErrorResponse = {
    success: false,
    message,
    error: { code, ...(extra.fields === undefined ? {} : { fields: extra.fields }) }
  };

  return {
    status,
    body: envelope,
    ...(extra.headers === undefined ? {} : { headers: extra.headers })
  };
};

/**
 * Pages an array the way the backend's `?page=&limit=` contract does, so the
 * pager the dashboard renders is driven by a real `pagination` block rather than
 * by a hand-written one.
 */
export const pageOf = <TItem>(all: TItem[], page: number, limit: number): StubResponse => {
  const start = (page - 1) * limit;

  return paged(all.slice(start, start + limit), { page, limit, total: all.length });
};

/** The numeric query parameters every list route shares, with the backend's defaults. */
export const readPaging = (query: URLSearchParams, defaultLimit = 20): { page: number; limit: number } => {
  const page = Number.parseInt(query.get("page") ?? "1", 10);
  const limit = Number.parseInt(query.get("limit") ?? String(defaultLimit), 10);

  return {
    page: Number.isFinite(page) && page > 0 ? page : 1,
    limit: Number.isFinite(limit) && limit > 0 ? limit : defaultLimit
  };
};

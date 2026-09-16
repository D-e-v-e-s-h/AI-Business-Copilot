import type { ApiPaginatedResponse, ListReportsQuery, Report } from "@copilot/types";

import type { ApiClient } from "../api-client";

/**
 * Feature API module for the Reports APIs - the two routes the backend already
 * exposes, and nothing more. No endpoint is invented here.
 *
 * There is deliberately no re-send and no regenerate: the backend defines no
 * route for either, and both carry idempotency questions the architecture has
 * not answered. Reports are produced by the scheduled pipeline and removed by
 * the 90-day retention rule, so this module is read-only by construction.
 */

const BASE_PATH = "/api/reports";

export interface ReportsApi {
  list(query?: ListReportsQuery): Promise<ApiPaginatedResponse<Report>>;
  /**
   * The one binary endpoint in the whole API: `application/pdf` bytes rather
   * than the frozen `{success, message, data}` envelope. Its *error* responses
   * are still envelopes, so a failure arrives as a normal `ApiError`.
   *
   * Returns the bytes and stops there. Naming a file and handing it to the
   * browser needs `document` and `URL.createObjectURL`, and this package is
   * shared with the widget - it must not assume a DOM.
   */
  download(reportId: string): Promise<Blob>;
}

export const createReportsApi = (client: ApiClient): ReportsApi => ({
  /**
   * `envelope` mode: the pager is rendered from `pagination`, which unwrapping
   * to `data` would discard.
   */
  list: async (query = {}) =>
    client.request<ApiPaginatedResponse<Report>>(BASE_PATH, {
      expect: "envelope",
      query: {
        // Undefined is dropped by the client, so "no filter" sends no parameter
        // at all rather than an empty one the strict backend DTO would reject.
        applicationId: query.applicationId,
        from: query.from,
        to: query.to,
        page: query.page,
        limit: query.limit
      }
    }),

  download: async (reportId) =>
    client.request(`${BASE_PATH}/${encodeURIComponent(reportId)}`, { expect: "blob" })
});

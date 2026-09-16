import type {
  Analytics,
  ApiPaginatedResponse,
  ListAnalyticsForApplicationQuery,
  ListAnalyticsQuery
} from "@copilot/types";

import type { ApiClient } from "../api-client";

/**
 * Feature API module for the Analytics APIs - the three routes the backend
 * already exposes, and nothing more. No endpoint is invented here.
 *
 * The module is read-only by construction, and that is the backend's shape
 * rather than this module's caution: analytics documents are written by the
 * scheduled report pipeline's "Store Analytics" step, and the architecture
 * defines no create, update or delete route for them.
 *
 * The two listings are deliberately asymmetric, again following the backend:
 * the company-wide one is paginated, the per-application one takes a date range
 * and a cap and returns a bare array with no pagination block at all.
 */

const BASE_PATH = "/api/analytics";

export interface AnalyticsApi {
  /**
   * Every application's snapshots for the caller's company, newest first.
   * `envelope` mode, because the pager is rendered from `pagination`.
   *
   * There is no `applicationId` filter on this route: use
   * `listForApplication` for one application.
   */
  list(query?: ListAnalyticsQuery): Promise<ApiPaginatedResponse<Analytics>>;
  /**
   * One application's snapshots, newest first, capped at `limit`. Returns the
   * array itself - this route sends no `pagination` block, so there is nothing
   * to page with and none is faked here.
   *
   * A `from` later than `to` is a 400 `VALIDATION_ERROR` from the use case.
   */
  listForApplication(applicationId: string, query?: ListAnalyticsForApplicationQuery): Promise<Analytics[]>;
  /** 404 `NOT_FOUND` for an unknown id, and for another company's - they are indistinguishable by design. */
  get(analyticsId: string): Promise<Analytics>;
}

export const createAnalyticsApi = (client: ApiClient): AnalyticsApi => ({
  list: async (query = {}) =>
    client.request<ApiPaginatedResponse<Analytics>>(BASE_PATH, {
      expect: "envelope",
      query: {
        // Undefined is dropped by the client, so "not specified" sends no
        // parameter at all rather than an empty one the strict DTO would reject.
        page: query.page,
        limit: query.limit
      }
    }),

  listForApplication: async (applicationId, query = {}) =>
    client.request<Analytics[]>(`${BASE_PATH}/application/${encodeURIComponent(applicationId)}`, {
      query: {
        from: query.from,
        to: query.to,
        limit: query.limit
      }
    }),

  get: async (analyticsId) => client.request<Analytics>(`${BASE_PATH}/${encodeURIComponent(analyticsId)}`)
});

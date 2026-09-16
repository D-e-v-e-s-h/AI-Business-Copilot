/**
 * Request shapes for the Analytics APIs, mirroring the backend's Zod DTOs
 * exactly. Those DTOs are `.strict()`, so an extra field is a 400 rather than a
 * field quietly ignored - which is why these are modelled rather than left as
 * loose records.
 *
 * Note what is *not* here. The company-wide listing takes `page` and `limit` and
 * nothing else: it has no `applicationId` filter, no date range and no ordering
 * parameter, and the per-application listing has no `page`. Neither is an
 * omission in this file - the backend defines neither, and inventing one here
 * would produce a request it answers with a validation error.
 */

/** `GET /api/analytics` - the company-wide, paginated listing. */
export interface ListAnalyticsQuery {
  /** Defaults to 1 at the backend. */
  page?: number;
  /** 1-100, defaults to 20 at the backend. */
  limit?: number;
}

/**
 * `GET /api/analytics/application/:applicationId` - one application's snapshots,
 * newest first, capped at `limit`. There is no pagination block in the response
 * and no page parameter in the request: this route returns a bare array.
 */
export interface ListAnalyticsForApplicationQuery {
  /** `YYYY-MM-DD`, inclusive, compared against `date`. */
  from?: string;
  to?: string;
  /** 1-100, defaults to 20 at the backend. */
  limit?: number;
}

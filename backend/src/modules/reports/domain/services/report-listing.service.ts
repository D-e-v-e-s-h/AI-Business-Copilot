import { isStoredReportExpired, type StoredReport } from "../entities/stored-report.entity.js";
import type { ListReportsFilter, ListReportsResult } from "../repository/report.repository.js";

/**
 * The whole of the frozen `GET /api/reports` contract that is *not* an equality
 * filter — date range, expiry exclusion, `reportDate` descending ordering and
 * pagination — as pure functions over an array.
 *
 * It lives in the domain rather than inside the Firestore repository so it can
 * be tested without a store, and so the approved Milestone 27 decision is
 * expressed once: Firestore performs equality filtering only (`companyId`, and
 * `applicationId` when supplied) and everything else happens in memory. That
 * keeps the `reports` collection out of the composite-index requirement
 * entirely — `test/firestore-indexes.test.ts` asserts that in both directions.
 *
 * In-memory is the right trade here rather than a concession: 90-day retention
 * caps a company at roughly one document per application per day, which is the
 * smallest bounded set of any collection in the system, and it matches what
 * eight of the ten shipped Firestore repositories already do.
 */

/** `YYYY-MM-DD` strings compare correctly with plain lexicographic ordering. */
const withinRange = (reportDate: string, from?: string, to?: string): boolean =>
  (from === undefined || reportDate >= from) && (to === undefined || reportDate <= to);

/**
 * Newest report first. `createdAt` breaks a tie between two applications that
 * produced a report for the same date, and `reportId` breaks the remaining tie
 * so the order is total — pagination over a partially-ordered list can
 * otherwise show or skip the same row on different pages.
 */
export const compareStoredReports = (a: StoredReport, b: StoredReport): number =>
  b.reportDate.localeCompare(a.reportDate) ||
  b.createdAt.localeCompare(a.createdAt) ||
  a.reportId.localeCompare(b.reportId);

/**
 * `total` counts everything that survives filtering, not the page — the frozen
 * Chapter 9 pagination envelope reports the size of the whole result set.
 */
export const selectStoredReports = (
  reports: readonly StoredReport[],
  filter: ListReportsFilter
): ListReportsResult => {
  const matching = reports
    .filter((report) => filter.applicationId === undefined || report.applicationId === filter.applicationId)
    .filter((report) => withinRange(report.reportDate, filter.from, filter.to))
    .filter((report) => !isStoredReportExpired(report, filter.now));

  matching.sort(compareStoredReports);

  const start = (filter.page - 1) * filter.limit;

  return { items: matching.slice(start, start + filter.limit), total: matching.length };
};

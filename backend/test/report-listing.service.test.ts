import assert from "node:assert/strict";
import test from "node:test";

import {
  computeReportExpiry,
  type StoredReport
} from "../src/modules/reports/domain/entities/stored-report.entity.js";
import { selectStoredReports } from "../src/modules/reports/domain/services/report-listing.service.js";

const now = new Date("2026-08-27T00:00:00.000Z");
const page = { page: 1, limit: 20, now };

const aReport = (overrides: Partial<StoredReport> = {}): StoredReport => {
  const reportDate = overrides.reportDate ?? "2026-08-27";
  const createdAt = overrides.createdAt ?? `${reportDate}T05:00:00.000Z`;

  return {
    reportId: `report:rs-1:${reportDate}`,
    companyId: "company-1",
    applicationId: "app-1",
    reportSettingId: "rs-1",
    reportDate,
    storagePath: `reports/company-1/rs-1/${reportDate}.pdf`,
    fileName: `business-report-${reportDate}.pdf`,
    contentType: "application/pdf",
    fileSize: 1024,
    createdAt,
    expiresAt: computeReportExpiry(createdAt),
    ...overrides
  };
};

test("orders by reportDate descending", () => {
  const result = selectStoredReports(
    [aReport({ reportDate: "2026-08-25" }), aReport({ reportDate: "2026-08-27" }), aReport({ reportDate: "2026-08-26" })],
    page
  );

  assert.deepEqual(result.items.map((report) => report.reportDate), ["2026-08-27", "2026-08-26", "2026-08-25"]);
});

test("the ordering is total, so pagination cannot show or skip the same row twice", () => {
  // Two applications producing a report for the same date is the ordinary case,
  // not an edge one: without a tie-break the page boundary is unstable.
  const sameDate = [
    aReport({ reportId: "report:rs-2:2026-08-27", reportSettingId: "rs-2", applicationId: "app-2" }),
    aReport({ reportId: "report:rs-1:2026-08-27" }),
    aReport({ reportId: "report:rs-3:2026-08-27", reportSettingId: "rs-3", applicationId: "app-3" })
  ];

  const first = selectStoredReports(sameDate, page).items.map((report) => report.reportId);
  const shuffled = selectStoredReports([...sameDate].reverse(), page).items.map((report) => report.reportId);

  assert.deepEqual(first, shuffled);
  assert.deepEqual(first, ["report:rs-1:2026-08-27", "report:rs-2:2026-08-27", "report:rs-3:2026-08-27"]);
});

test("filters by applicationId when one is supplied, and by nothing when it is not", () => {
  const reports = [aReport(), aReport({ applicationId: "app-2", reportId: "report:rs-2:2026-08-27" })];

  assert.equal(selectStoredReports(reports, page).total, 2);
  assert.equal(selectStoredReports(reports, { ...page, applicationId: "app-2" }).total, 1);
  assert.equal(
    selectStoredReports(reports, { ...page, applicationId: "app-2" }).items[0]?.applicationId,
    "app-2"
  );
});

test("from and to are inclusive bounds on reportDate", () => {
  const reports = ["2026-08-24", "2026-08-25", "2026-08-26", "2026-08-27"].map((reportDate) =>
    aReport({ reportDate, reportId: `report:rs-1:${reportDate}` })
  );

  assert.deepEqual(
    selectStoredReports(reports, { ...page, from: "2026-08-25", to: "2026-08-26" }).items.map((r) => r.reportDate),
    ["2026-08-26", "2026-08-25"]
  );
  assert.equal(selectStoredReports(reports, { ...page, from: "2026-08-26" }).total, 2);
  assert.equal(selectStoredReports(reports, { ...page, to: "2026-08-25" }).total, 2);
});

test("omitting both bounds filters no dates at all", () => {
  // Both fixtures are inside the 90-day window, so the only thing that could
  // remove one here is a date filter — which is the point of the assertion.
  const reports = [aReport({ reportDate: "2026-06-01", reportId: "report:rs-1:2026-06-01" }), aReport()];

  assert.equal(selectStoredReports(reports, page).total, 2);
});

test("expired reports are excluded, from the page and from the total", () => {
  // "Report APIs exclude reports whose expiresAt has passed" — enforced on read
  // as well as by the TTL policy, because a TTL deletion can lag by ~24 hours.
  const live = aReport({ reportDate: "2026-08-27" });
  const expired = aReport({
    reportDate: "2026-01-01",
    reportId: "report:rs-1:2026-01-01",
    createdAt: "2026-01-01T05:00:00.000Z"
  });

  const result = selectStoredReports([live, expired], page);

  assert.equal(result.total, 1, "an excluded report must not be counted either");
  assert.deepEqual(result.items.map((report) => report.reportId), [live.reportId]);
});

test("paginates while reporting the size of the whole filtered set", () => {
  const reports = ["2026-08-24", "2026-08-25", "2026-08-26", "2026-08-27"].map((reportDate) =>
    aReport({ reportDate, reportId: `report:rs-1:${reportDate}` })
  );

  const first = selectStoredReports(reports, { ...page, limit: 2 });
  const second = selectStoredReports(reports, { ...page, page: 2, limit: 2 });

  assert.equal(first.total, 4);
  assert.equal(second.total, 4);
  assert.deepEqual(first.items.map((r) => r.reportDate), ["2026-08-27", "2026-08-26"]);
  assert.deepEqual(second.items.map((r) => r.reportDate), ["2026-08-25", "2026-08-24"]);
});

test("a page beyond the end is empty rather than an error", () => {
  const result = selectStoredReports([aReport()], { ...page, page: 9 });

  assert.deepEqual(result.items, []);
  assert.equal(result.total, 1);
});

test("filters combine", () => {
  const reports = [
    aReport({ reportDate: "2026-08-26", reportId: "report:rs-1:2026-08-26" }),
    aReport({ reportDate: "2026-08-26", reportId: "report:rs-2:2026-08-26", applicationId: "app-2" }),
    aReport({ reportDate: "2026-08-20", reportId: "report:rs-2:2026-08-20", applicationId: "app-2" })
  ];

  const result = selectStoredReports(reports, { ...page, applicationId: "app-2", from: "2026-08-25" });

  assert.equal(result.total, 1);
  assert.equal(result.items[0]?.reportId, "report:rs-2:2026-08-26");
});

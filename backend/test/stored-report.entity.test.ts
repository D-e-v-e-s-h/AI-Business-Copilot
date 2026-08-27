import assert from "node:assert/strict";
import test from "node:test";

import { buildReportJobId } from "../src/modules/reports/domain/entities/report-job.entity.js";
import {
  buildReportFileName,
  buildReportId,
  buildReportStoragePath,
  computeReportExpiry,
  isStoredReportExpired,
  REPORT_CONTENT_TYPE,
  REPORT_RETENTION_DAYS
} from "../src/modules/reports/domain/entities/stored-report.entity.js";

test("reportId follows the frozen rule report:<reportSettingId>:<reportDate>", () => {
  assert.equal(buildReportId("settings123", "2026-08-27"), "report:settings123:2026-08-27");
});

test("reportId is deterministic, so a retried job converges on one document", () => {
  assert.equal(buildReportId("rs-1", "2026-08-27"), buildReportId("rs-1", "2026-08-27"));
});

test("reportId is distinct from the BullMQ job id for the same report", () => {
  // The Excalidraw calls this out explicitly. The job id is colon-free because
  // BullMQ rejects colon-bearing custom ids outside a legacy branch; Firestore
  // has no such restriction. The two look alike and are never interchangeable.
  const payload = { reportSettingId: "rs-1", companyId: "company-1", applicationId: "app-1", reportDate: "2026-08-27" };

  assert.equal(buildReportId("rs-1", "2026-08-27"), "report:rs-1:2026-08-27");
  assert.equal(buildReportJobId(payload), "report-rs-1-2026-08-27");
  assert.notEqual(buildReportId("rs-1", "2026-08-27"), buildReportJobId(payload));
  assert.doesNotMatch(buildReportJobId(payload), /:/);
});

test("storagePath is company-scoped in its first segment and deterministic", () => {
  assert.equal(
    buildReportStoragePath("company123", "settings123", "2026-08-27"),
    "reports/company123/settings123/2026-08-27.pdf"
  );
  assert.equal(
    buildReportStoragePath("company-1", "rs-1", "2026-08-27"),
    buildReportStoragePath("company-1", "rs-1", "2026-08-27")
  );
});

test("two companies can never resolve to the same storage path", () => {
  assert.notEqual(
    buildReportStoragePath("company-1", "rs-1", "2026-08-27"),
    buildReportStoragePath("company-2", "rs-1", "2026-08-27")
  );
});

test("fileName follows the frozen rule business-report-<reportDate>.pdf", () => {
  assert.equal(buildReportFileName("2026-08-27"), "business-report-2026-08-27.pdf");
});

test("expiry is exactly 90 days after creation", () => {
  assert.equal(REPORT_RETENTION_DAYS, 90);

  const expiresAt = computeReportExpiry("2026-08-27T05:00:00.000Z");

  assert.ok(expiresAt instanceof Date);
  assert.equal(expiresAt.toISOString(), "2026-11-25T05:00:00.000Z");
});

test("expiry follows createdAt, so preserving createdAt preserves the retention window", () => {
  // Re-storing the same report does not restart its 90 days: the report is one
  // report, and the second write is a retry of the first.
  const first = computeReportExpiry("2026-08-27T05:00:00.000Z");
  const retry = computeReportExpiry("2026-08-27T05:00:00.000Z");

  assert.equal(first.getTime(), retry.getTime());
});

test("a report is expired at its expiry instant, not only after it", () => {
  const expiresAt = new Date("2026-11-25T05:00:00.000Z");

  assert.equal(isStoredReportExpired({ expiresAt }, new Date("2026-11-25T04:59:59.999Z")), false);
  assert.equal(isStoredReportExpired({ expiresAt }, new Date("2026-11-25T05:00:00.000Z")), true);
  assert.equal(isStoredReportExpired({ expiresAt }, new Date("2026-11-25T05:00:00.001Z")), true);
});

test("an unparseable expiry is treated as expired rather than as forever", () => {
  // The safe direction: a malformed document hides rather than becoming
  // permanently visible and permanently un-deletable by the TTL policy.
  assert.equal(isStoredReportExpired({ expiresAt: new Date("not-a-date") }, new Date("2026-08-27T00:00:00Z")), true);
});

test("every stored report is a PDF", () => {
  assert.equal(REPORT_CONTENT_TYPE, "application/pdf");
});

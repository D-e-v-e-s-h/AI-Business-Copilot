import assert from "node:assert/strict";
import test from "node:test";

import { isValidReportDate } from "../src/modules/reports/domain/services/report-date.service.js";

test("accepts real calendar dates in YYYY-MM-DD form", () => {
  for (const date of ["2026-08-23", "2026-01-01", "2026-12-31", "2024-02-29", "2000-02-29", "1999-06-15"]) {
    assert.equal(isValidReportDate(date), true, `expected "${date}" to be accepted`);
  }
});

test("rejects an out-of-range month", () => {
  assert.equal(isValidReportDate("2026-13-01"), false);
  assert.equal(isValidReportDate("2026-00-01"), false);
});

test("rejects a day that does not exist in that month", () => {
  assert.equal(isValidReportDate("2026-02-30"), false);
  assert.equal(isValidReportDate("2026-02-29"), false);
  assert.equal(isValidReportDate("2026-04-31"), false);
  assert.equal(isValidReportDate("2026-01-32"), false);
  assert.equal(isValidReportDate("2026-01-00"), false);
});

test("rejects a two-digit year", () => {
  assert.equal(isValidReportDate("26-01-01"), false);
});

test("rejects empty and whitespace-only values", () => {
  assert.equal(isValidReportDate(""), false);
  assert.equal(isValidReportDate("   "), false);
});

test("rejects other formats and non-date text", () => {
  for (const date of [
    "2026-8-23",
    "2026/08/23",
    "23-08-2026",
    "2026-08-23T00:00:00.000Z",
    "2026-08-23 ",
    " 2026-08-23",
    "today",
    "20260823",
    "2026-08"
  ]) {
    assert.equal(isValidReportDate(date), false, `expected "${date}" to be rejected`);
  }
});

test("rejects a padded-number trick that Number() would otherwise accept", () => {
  assert.equal(isValidReportDate("2026-+8-23"), false);
  assert.equal(isValidReportDate("2026-08-2e1"), false);
});

import assert from "node:assert/strict";
import test from "node:test";

import {
  endOfDayTimestamp,
  isValidDateRange,
  startOfDayTimestamp,
  toCreatedAtRange
} from "../src/modules/activity-logs/domain/services/activity-log-range.service.js";

/**
 * The frozen query contract filters by calendar date; the stored field is an
 * ISO timestamp. These tests pin the translation, and in particular the
 * asymmetry that makes a naive implementation lose data at exactly one end of
 * the range.
 */

test("expands a from-date to the first instant of that day", () => {
  assert.equal(startOfDayTimestamp("2026-08-01"), "2026-08-01T00:00:00.000Z");
});

test("expands a to-date to the last instant of that day", () => {
  assert.equal(endOfDayTimestamp("2026-08-10"), "2026-08-10T23:59:59.999Z");
});

test("a log written during the final day of the range is inside it", () => {
  // The bug this prevents: comparing `createdAt` against a bare date makes
  // "2026-08-10T11:45:00.000Z" <= "2026-08-10" false, so an audit query would
  // silently drop everything that happened on its own end date.
  const { fromTimestamp, toTimestamp } = toCreatedAtRange("2026-08-01", "2026-08-10");
  const createdAt = "2026-08-10T11:45:00.000Z";

  assert.ok(fromTimestamp !== undefined && toTimestamp !== undefined);
  assert.ok(createdAt >= fromTimestamp);
  assert.ok(createdAt <= toTimestamp, "a log from the last day of the range must be included");
});

test("a log written at the very start of the first day is inside the range", () => {
  const { fromTimestamp } = toCreatedAtRange("2026-08-01", "2026-08-10");

  assert.ok("2026-08-01T00:00:00.000Z" >= fromTimestamp!);
});

test("logs just outside either end are excluded", () => {
  const { fromTimestamp, toTimestamp } = toCreatedAtRange("2026-08-01", "2026-08-10");

  assert.equal("2026-07-31T23:59:59.999Z" >= fromTimestamp!, false);
  assert.equal("2026-08-11T00:00:00.000Z" <= toTimestamp!, false);
});

test("either bound may be omitted — the filters are independent and combinable", () => {
  assert.deepEqual(toCreatedAtRange("2026-08-01", undefined), { fromTimestamp: "2026-08-01T00:00:00.000Z" });
  assert.deepEqual(toCreatedAtRange(undefined, "2026-08-10"), { toTimestamp: "2026-08-10T23:59:59.999Z" });
  assert.deepEqual(toCreatedAtRange(undefined, undefined), {});
});

test("a single-day range covers that whole day", () => {
  const { fromTimestamp, toTimestamp } = toCreatedAtRange("2026-08-08", "2026-08-08");

  assert.ok("2026-08-08T00:00:00.000Z" >= fromTimestamp!);
  assert.ok("2026-08-08T23:59:59.000Z" <= toTimestamp!);
});

test("from after to is rejected; equal or ordered bounds are accepted", () => {
  assert.equal(isValidDateRange("2026-08-10", "2026-08-01"), false);
  assert.equal(isValidDateRange("2026-08-01", "2026-08-10"), true);
  assert.equal(isValidDateRange("2026-08-01", "2026-08-01"), true);
});

test("a half-open range is always valid — there is nothing to contradict", () => {
  assert.equal(isValidDateRange("2026-08-01", undefined), true);
  assert.equal(isValidDateRange(undefined, "2026-08-01"), true);
  assert.equal(isValidDateRange(undefined, undefined), true);
});

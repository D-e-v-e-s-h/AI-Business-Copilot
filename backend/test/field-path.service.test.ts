import assert from "node:assert/strict";
import test from "node:test";

import {
  resolvePath,
  resolveRows,
  toReportLabel,
  toReportNumber
} from "../src/modules/reports/domain/services/field-path.service.js";

test("resolveRows - treats the response root as the row array when both paths are top-level", () => {
  const response = [
    { month: "January", total_sales: 100 },
    { month: "February", total_sales: 200 }
  ];

  const resolution = resolveRows(response, "month", "total_sales");

  assert.equal(resolution.ok, true);
  assert(resolution.ok);
  assert.equal(resolution.rows.length, 2);
  assert.deepEqual(resolution.suffixes, [["month"], ["total_sales"]]);
});

test("resolveRows - locates a nested row array from the paths' common prefix", () => {
  const response = { data: [{ month: "January", total_sales: 100 }] };

  const resolution = resolveRows(response, "data.month", "data.total_sales");

  assert(resolution.ok);
  assert.deepEqual(resolution.rows, [{ month: "January", total_sales: 100 }]);
  assert.deepEqual(resolution.suffixes, [["month"], ["total_sales"]]);
});

test("resolveRows - supports a deeply nested row array", () => {
  const response = { result: { items: [{ name: "Widget", qty: 3 }] } };

  const resolution = resolveRows(response, "result.items.name", "result.items.qty");

  assert(resolution.ok);
  assert.deepEqual(resolution.rows, [{ name: "Widget", qty: 3 }]);
});

test("resolveRows - fails when the common prefix does not point at an array", () => {
  const response = { data: { month: "January", total_sales: 100 } };

  const resolution = resolveRows(response, "data.month", "data.total_sales");

  assert.equal(resolution.ok, false);
  assert(!resolution.ok);
  assert.match(resolution.reason, /Expected a list of rows at "data"/);
});

test("resolveRows - fails when the two paths share no prefix and the root is not an array", () => {
  const resolution = resolveRows({ a: [{ x: 1 }], b: [{ y: 2 }] }, "a.x", "b.y");

  assert(!resolution.ok);
  assert.match(resolution.reason, /Expected a list of rows at the response root/);
});

test("resolveRows - fails when one path names the row itself rather than a field on it", () => {
  const resolution = resolveRows({ data: [1, 2] }, "data", "data.value");

  assert(!resolution.ok);
  assert.match(resolution.reason, /do not both name a field on a row/);
});

test("resolveRows - fails when the configured path is missing from the response", () => {
  const resolution = resolveRows({ other: [] }, "data.month", "data.total");

  assert(!resolution.ok);
});

test("resolvePath - reads a nested value and returns undefined for a missing segment", () => {
  assert.equal(resolvePath({ a: { b: 7 } }, ["a", "b"]), 7);
  assert.equal(resolvePath({ a: { b: 7 } }, ["a", "c"]), undefined);
  assert.equal(resolvePath({ a: 7 }, ["a", "b"]), undefined);
  assert.equal(resolvePath(null, ["a"]), undefined);
});

test("resolvePath - does not read through an array", () => {
  assert.equal(resolvePath({ a: [{ b: 1 }] }, ["a", "b"]), undefined);
});

test("toReportNumber - accepts finite numbers and fully numeric strings", () => {
  assert.equal(toReportNumber(52000), 52000);
  assert.equal(toReportNumber(-3.5), -3.5);
  assert.equal(toReportNumber(0), 0);
  assert.equal(toReportNumber("52000"), 52000);
  assert.equal(toReportNumber("1250.75"), 1250.75);
  assert.equal(toReportNumber(" 42 "), 42);
});

test("toReportNumber - rejects values that are not safely numeric", () => {
  assert.equal(toReportNumber("52,000"), null);
  assert.equal(toReportNumber("$52000"), null);
  assert.equal(toReportNumber("12 units"), null);
  assert.equal(toReportNumber(""), null);
  assert.equal(toReportNumber(Number.NaN), null);
  assert.equal(toReportNumber(Number.POSITIVE_INFINITY), null);
  assert.equal(toReportNumber(true), null);
  assert.equal(toReportNumber(null), null);
  assert.equal(toReportNumber(undefined), null);
  assert.equal(toReportNumber({ value: 1 }), null);
  assert.equal(toReportNumber([1]), null);
});

test("toReportLabel - accepts non-empty strings and finite numbers, rejects everything else", () => {
  assert.equal(toReportLabel("January"), "January");
  assert.equal(toReportLabel("  Electronics  "), "Electronics");
  assert.equal(toReportLabel(3), "3");
  assert.equal(toReportLabel(""), null);
  assert.equal(toReportLabel("   "), null);
  assert.equal(toReportLabel(true), null);
  assert.equal(toReportLabel(null), null);
  assert.equal(toReportLabel(undefined), null);
  assert.equal(toReportLabel({ name: "x" }), null);
});

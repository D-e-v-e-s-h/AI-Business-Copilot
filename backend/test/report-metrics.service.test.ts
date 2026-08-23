import assert from "node:assert/strict";
import test from "node:test";

import type { ReportSections } from "../src/modules/reports/domain/entities/report.entity.js";
import { buildAnalyticsMetrics } from "../src/modules/reports/domain/services/report-metrics.service.js";

const sections = (overrides: Partial<ReportSections> = {}): ReportSections => ({
  salesTrend: { status: "AVAILABLE", rows: [{ label: "Jan", value: 100 }, { label: "Feb", value: 250 }] },
  categoryWiseSales: { status: "AVAILABLE", rows: [{ label: "Electronics", value: 300 }] },
  topProducts: { status: "AVAILABLE", rows: [{ name: "A", value: 5 }, { name: "B", value: 3 }] },
  lowStockProducts: { status: "AVAILABLE", rows: [{ name: "C", stock: 1 }] },
  ...overrides
});

test("buildAnalyticsMetrics - sums value series and counts product tables into the frozen metric shape", () => {
  const metrics = buildAnalyticsMetrics(sections());

  assert.deepEqual(metrics, [
    { key: "salesTrend.total", label: "Sales Trend Total", value: 350 },
    { key: "categoryWiseSales.total", label: "Category Wise Sales Total", value: 300 },
    { key: "topProducts.count", label: "Top Products", value: 2 },
    { key: "lowStockProducts.count", label: "Low Stock Products", value: 1 }
  ]);
});

test("buildAnalyticsMetrics - every metric value is a number, matching the frozen analytics document", () => {
  for (const metric of buildAnalyticsMetrics(sections())) {
    assert.equal(typeof metric.key, "string");
    assert.equal(typeof metric.label, "string");
    assert.equal(typeof metric.value, "number");
  }
});

test("buildAnalyticsMetrics - omits unavailable sections instead of recording a misleading zero", () => {
  const metrics = buildAnalyticsMetrics(
    sections({
      salesTrend: { status: "UNAVAILABLE", reason: "no mapping" },
      lowStockProducts: { status: "UNAVAILABLE", reason: "call failed" }
    })
  );

  assert.deepEqual(
    metrics.map((metric) => metric.key),
    ["categoryWiseSales.total", "topProducts.count"]
  );
});

test("buildAnalyticsMetrics - returns no metrics when no section could be produced", () => {
  const metrics = buildAnalyticsMetrics({
    salesTrend: { status: "UNAVAILABLE", reason: "x" },
    categoryWiseSales: { status: "UNAVAILABLE", reason: "x" },
    topProducts: { status: "UNAVAILABLE", reason: "x" },
    lowStockProducts: { status: "UNAVAILABLE", reason: "x" }
  });

  assert.deepEqual(metrics, []);
});

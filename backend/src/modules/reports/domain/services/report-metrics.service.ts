import type { AnalyticsMetric } from "../../../analytics/domain/entities/analytics.entity.js";
import type { ReportSections } from "../entities/report.entity.js";

/**
 * Reduces the normalized report to the flat `{ key, label, value: number }[]`
 * shape the frozen analytics collection stores ("Total Sales: 52000").
 *
 * A chart series and a product table cannot be represented in that field, so
 * the snapshot deliberately keeps only scalar roll-ups — sums for the two value
 * series, counts for the two product tables. The full per-section detail lives
 * in the generated PDF. This keeps Milestone 13's read APIs and the frozen
 * document shape untouched.
 *
 * Only available sections contribute a metric: a section that could not be
 * produced is absent rather than recorded as zero, which would read as a real
 * business figure.
 */
export const buildAnalyticsMetrics = (sections: ReportSections): AnalyticsMetric[] => {
  const metrics: AnalyticsMetric[] = [];

  if (sections.salesTrend.status === "AVAILABLE") {
    metrics.push({
      key: "salesTrend.total",
      label: "Sales Trend Total",
      value: sections.salesTrend.rows.reduce((total, point) => total + point.value, 0)
    });
  }

  if (sections.categoryWiseSales.status === "AVAILABLE") {
    metrics.push({
      key: "categoryWiseSales.total",
      label: "Category Wise Sales Total",
      value: sections.categoryWiseSales.rows.reduce((total, slice) => total + slice.value, 0)
    });
  }

  if (sections.topProducts.status === "AVAILABLE") {
    metrics.push({
      key: "topProducts.count",
      label: "Top Products",
      value: sections.topProducts.rows.length
    });
  }

  if (sections.lowStockProducts.status === "AVAILABLE") {
    metrics.push({
      key: "lowStockProducts.count",
      label: "Low Stock Products",
      value: sections.lowStockProducts.rows.length
    });
  }

  return metrics;
};

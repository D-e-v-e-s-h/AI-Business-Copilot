import type { ReportSectionKey } from "../../../report-settings/domain/entities/report-settings.entity.js";

/**
 * Architecture_Design.excalidraw "ANALYTICAL REPORT DESIGN" → "🏆 Top 5
 * Products: Normalize using sectionFieldMapping, sort by valueField descending,
 * then include the highest 5 products."
 *
 * The ranking is therefore performed here and never assumed of the customer's
 * API, which is free to return its products in any order.
 */
export const TOP_PRODUCTS_LIMIT = 5;

/** 📈 Sales Trend (Bar Chart). */
export type SalesTrendPoint = { label: string; value: number };

/** 🥧 Category Wise Sales (Pie Chart). */
export type CategorySalesSlice = { label: string; value: number };

/** 🏆 Top 5 Products. */
export type TopProduct = { name: string; value: number };

/** ⚠ Low Stock Products. */
export type LowStockProduct = { name: string; stock: number };

/**
 * A section either normalized cleanly or it did not. There is no partial state:
 * per the Milestone 15 rules, a configured field that is missing, has an invalid
 * type, or cannot safely produce the required structure makes the whole section
 * "No data available" rather than guessing or silently dropping rows.
 *
 * `reason` is internal diagnostic text. It is rendered nowhere, and is never
 * sent to OpenAI — only the normalized rows are.
 */
export type ReportSectionData<TRow> =
  | { status: "AVAILABLE"; rows: TRow[] }
  | { status: "UNAVAILABLE"; reason: string };

export type ReportSections = {
  salesTrend: ReportSectionData<SalesTrendPoint>;
  categoryWiseSales: ReportSectionData<CategorySalesSlice>;
  topProducts: ReportSectionData<TopProduct>;
  lowStockProducts: ReportSectionData<LowStockProduct>;
};

export type ReportSectionRow = SalesTrendPoint | CategorySalesSlice | TopProduct | LowStockProduct;

export const UNAVAILABLE_SECTION_TEXT = "No data available";

export const REPORT_SECTION_TITLES: Readonly<Record<ReportSectionKey, string>> = {
  salesTrend: "Sales Trend",
  categoryWiseSales: "Category Wise Sales",
  topProducts: "Top 5 Products",
  lowStockProducts: "Low Stock Products"
};

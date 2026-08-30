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

/**
 * The most rows a section may carry into the chart and PDF renderers —
 * Milestone 35.
 *
 * This is a **rendering** bound, not a business rule. Milestone 33 capped what
 * one tool response may buffer (2 MB) and what may reach an OpenAI prompt
 * (128 KB), but neither bounds this path: a permitted 2 MB response can still
 * normalize to tens of thousands of rows, which become that many Chart.js
 * labels on a fixed-size canvas and that many PDFKit table rows — an illegible
 * chart, a PDF of thousands of pages, and the work to build both, in a worker
 * running at up to the configured concurrency.
 *
 * A section past this threshold is marked UNAVAILABLE rather than shortened.
 * That is the deliberate choice: Milestone 15 established that "a bar or pie
 * chart drawn from a silently shortened dataset would misrepresent the
 * business", and a truncated low-stock table would understate a real problem.
 * Refusing the section says "no data available" — which is honest — where
 * trimming it would say something false about the business.
 *
 * One thousand is far above any legitimate section (a year of daily sales
 * points is 365; category counts are dozens; a low-stock list is at most
 * hundreds) and far below anything that renders sensibly, so it can only be
 * reached by a response that was never going to produce a usable report.
 *
 * It deliberately does **not** constrain Top 5 Products, whose ranking legally
 * reads a whole product catalogue and whose rendered output is always
 * TOP_PRODUCTS_LIMIT rows — the limit is applied to what a section renders,
 * not to what it read.
 */
export const MAX_RENDERABLE_SECTION_ROWS = 1_000;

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

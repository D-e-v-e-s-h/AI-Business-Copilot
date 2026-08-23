import type {
  CategorySalesSlice,
  LowStockProduct,
  SalesTrendPoint,
  TopProduct
} from "../entities/report.entity.js";

/**
 * Everything OpenAI is allowed to see when writing the report's narrative
 * sections. Deliberately only normalized business rows: no toolIds, endpoints,
 * credentials, Integration details, or tool-execution error text — an
 * unavailable section simply arrives as an empty array. This mirrors how the
 * Milestone 11 workflow passes `toolExecutionFailed` as a bare boolean rather
 * than the underlying error.
 */
export type ReportNarrativeInput = {
  date: string;
  salesTrend: SalesTrendPoint[];
  categoryWiseSales: CategorySalesSlice[];
  topProducts: TopProduct[];
  lowStockProducts: LowStockProduct[];
};

/**
 * The two narrative sections of Architecture_Design.excalidraw's report design.
 * The Excalidraw notes that Business Summary and Recommendations "are generated
 * from the fetched report data" — so both are grounded only in the normalized
 * rows above, never in raw API payloads.
 */
export interface ReportNarratorPort {
  generateBusinessSummary(input: ReportNarrativeInput): Promise<string>;
  generateRecommendations(input: ReportNarrativeInput): Promise<string[]>;
}

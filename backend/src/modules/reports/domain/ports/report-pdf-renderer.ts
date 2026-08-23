import type { ReportSections } from "../entities/report.entity.js";

/**
 * The finished report, in the exact order of Architecture_Design.excalidraw's
 * "ANALYTICAL REPORT DESIGN": Business Summary, Sales Trend (bar), Category
 * Wise Sales (pie), Top 5 Products, Low Stock Products, Recommendations.
 *
 * Chart images are already rendered PNGs; they are null when their section is
 * unavailable, in which case the renderer prints "No data available".
 */
export type ReportDocument = {
  applicationName: string;
  date: string;
  businessSummary: string;
  recommendations: string[];
  sections: ReportSections;
  salesTrendChart: Buffer | null;
  categoryWiseSalesChart: Buffer | null;
};

export interface ReportPdfRendererPort {
  render(document: ReportDocument): Promise<Buffer>;
}

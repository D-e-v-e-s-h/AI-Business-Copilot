import { createRequire } from "node:module";

import { UNAVAILABLE_SECTION_TEXT } from "../../modules/reports/domain/entities/report.entity.js";
import type {
  ReportDocument,
  ReportPdfRendererPort
} from "../../modules/reports/domain/ports/report-pdf-renderer.js";

/**
 * PDFKit ships two builds and its `exports` map sends a bare ESM `import` to the
 * browser one, which throws `Standard font "Helvetica" is not registered`.
 * `createRequire` selects the Node build, whose standard fonts are registered.
 */
const require = createRequire(import.meta.url);
// eslint-disable-next-line @typescript-eslint/no-var-requires
const PDFDocument = require("pdfkit") as typeof import("pdfkit");

const PAGE_MARGIN = 50;
const CONTENT_WIDTH = 595.28 - PAGE_MARGIN * 2;
const HEADING_COLOUR = "#111827";
const BODY_COLOUR = "#374151";
const MUTED_COLOUR = "#9ca3af";

type Document = InstanceType<typeof PDFDocument>;

/**
 * Renders the six sections of Architecture_Design.excalidraw's "ANALYTICAL
 * REPORT DESIGN", in order: Business Summary, Sales Trend (bar), Category Wise
 * Sales (pie), Top 5 Products, Low Stock Products, Recommendations.
 *
 * A section with no usable data prints "No data available" rather than being
 * omitted, so the report's shape stays constant and the owner can see which
 * mapping needs attention.
 */
export class PdfKitReportRenderer implements ReportPdfRendererPort {
  /**
   * `compress` defaults to on for production output; turning it off writes the
   * content streams as plain text, which makes a generated report inspectable.
   */
  public constructor(private readonly options: { compress?: boolean } = {}) {}

  public async render(document: ReportDocument): Promise<Buffer> {
    const pdf = new PDFDocument({
      size: "A4",
      margin: PAGE_MARGIN,
      bufferPages: true,
      compress: this.options.compress ?? true
    });
    const chunks: Buffer[] = [];

    pdf.on("data", (chunk: Buffer) => chunks.push(chunk));
    const completed = new Promise<void>((resolve, reject) => {
      pdf.on("end", () => resolve());
      pdf.on("error", reject);
    });

    this.writeHeader(pdf, document);
    this.writeBusinessSummary(pdf, document);
    this.writeChartSection(pdf, "Sales Trend", document.salesTrendChart);
    this.writeChartSection(pdf, "Category Wise Sales", document.categoryWiseSalesChart);
    this.writeTopProducts(pdf, document);
    this.writeLowStockProducts(pdf, document);
    this.writeRecommendations(pdf, document);

    pdf.end();
    await completed;

    return Buffer.concat(chunks);
  }

  private writeHeader(pdf: Document, document: ReportDocument): void {
    pdf.fillColor(HEADING_COLOUR).fontSize(22).text("Business Analytics Report");
    pdf.moveDown(0.3);
    pdf.fillColor(MUTED_COLOUR).fontSize(11).text(`${document.applicationName} — ${document.date}`);
    this.writeDivider(pdf);
  }

  private writeDivider(pdf: Document): void {
    pdf.moveDown(0.6);
    pdf
      .strokeColor("#e5e7eb")
      .lineWidth(1)
      .moveTo(PAGE_MARGIN, pdf.y)
      .lineTo(PAGE_MARGIN + CONTENT_WIDTH, pdf.y)
      .stroke();
    pdf.moveDown(0.8);
  }

  private writeSectionTitle(pdf: Document, title: string): void {
    // Keep a heading with at least some of its content instead of stranding it
    // at the bottom of a page.
    if (pdf.y > 660) {
      pdf.addPage();
    }

    pdf.fillColor(HEADING_COLOUR).fontSize(15).text(title);
    pdf.moveDown(0.4);
  }

  private writeUnavailable(pdf: Document): void {
    pdf.fillColor(MUTED_COLOUR).fontSize(11).text(UNAVAILABLE_SECTION_TEXT);
  }

  private writeBusinessSummary(pdf: Document, document: ReportDocument): void {
    this.writeSectionTitle(pdf, "Business Summary");
    pdf.fillColor(BODY_COLOUR).fontSize(11).text(document.businessSummary, { align: "left", width: CONTENT_WIDTH });
    this.writeDivider(pdf);
  }

  private writeChartSection(pdf: Document, title: string, chart: Buffer | null): void {
    this.writeSectionTitle(pdf, title);

    if (chart) {
      pdf.image(chart, { fit: [CONTENT_WIDTH, 260], align: "center" });
      pdf.moveDown(0.5);
    } else {
      this.writeUnavailable(pdf);
    }

    this.writeDivider(pdf);
  }

  private writeTable(pdf: Document, headers: [string, string], rows: Array<[string, string]>): void {
    const valueColumnWidth = 120;
    const nameColumnWidth = CONTENT_WIDTH - valueColumnWidth;

    const writeRow = (left: string, right: string, colour: string, size: number): void => {
      const top = pdf.y;

      pdf.fillColor(colour).fontSize(size).text(left, PAGE_MARGIN, top, { width: nameColumnWidth });
      const leftHeight = pdf.y - top;

      pdf.fontSize(size).text(right, PAGE_MARGIN + nameColumnWidth, top, {
        width: valueColumnWidth,
        align: "right"
      });

      pdf.y = top + Math.max(leftHeight, pdf.y - top);
      pdf.moveDown(0.35);
    };

    writeRow(headers[0], headers[1], MUTED_COLOUR, 10);

    for (const [name, value] of rows) {
      writeRow(name, value, BODY_COLOUR, 11);
    }
  }

  private writeTopProducts(pdf: Document, document: ReportDocument): void {
    this.writeSectionTitle(pdf, "Top 5 Products");

    const section = document.sections.topProducts;

    if (section.status === "AVAILABLE") {
      this.writeTable(
        pdf,
        ["Product", "Value"],
        section.rows.map((row) => [row.name, String(row.value)] as [string, string])
      );
    } else {
      this.writeUnavailable(pdf);
    }

    this.writeDivider(pdf);
  }

  private writeLowStockProducts(pdf: Document, document: ReportDocument): void {
    this.writeSectionTitle(pdf, "Low Stock Products");

    const section = document.sections.lowStockProducts;

    if (section.status === "AVAILABLE") {
      this.writeTable(
        pdf,
        ["Product", "Stock"],
        section.rows.map((row) => [row.name, String(row.stock)] as [string, string])
      );
    } else {
      this.writeUnavailable(pdf);
    }

    this.writeDivider(pdf);
  }

  private writeRecommendations(pdf: Document, document: ReportDocument): void {
    this.writeSectionTitle(pdf, "Recommendations");

    if (document.recommendations.length === 0) {
      this.writeUnavailable(pdf);
      return;
    }

    pdf.fillColor(BODY_COLOUR).fontSize(11);

    for (const recommendation of document.recommendations) {
      pdf.text(`•  ${recommendation}`, { width: CONTENT_WIDTH });
      pdf.moveDown(0.3);
    }
  }
}

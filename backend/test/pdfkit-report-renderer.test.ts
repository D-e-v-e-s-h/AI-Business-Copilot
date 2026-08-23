import assert from "node:assert/strict";
import test from "node:test";

import { ChartJsChartRenderer } from "../src/infrastructure/reports/chartjs-chart-renderer.js";
import { PdfKitReportRenderer } from "../src/infrastructure/reports/pdfkit-report-renderer.js";
import type { ReportSections } from "../src/modules/reports/domain/entities/report.entity.js";
import type { ReportDocument } from "../src/modules/reports/domain/ports/report-pdf-renderer.js";

const renderer = new PdfKitReportRenderer();

/** Uncompressed streams let the tests assert on the text actually written. */
const readableRenderer = new PdfKitReportRenderer({ compress: false });

const isPdf = (buffer: Buffer): boolean => buffer.subarray(0, 4).toString("latin1") === "%PDF";

/**
 * PDFKit writes show-text operands as hex strings (`[<48656c6c6f> 0] TJ`), so
 * the visible text is recovered by decoding every hex operand in order.
 */
const textOf = (pdf: Buffer): string =>
  [...pdf.toString("latin1").matchAll(/<((?:[0-9a-fA-F]{2})+)>/g)]
    .map((match) => Buffer.from(match[1] as string, "hex").toString("latin1"))
    .join("");

const availableSections = (): ReportSections => ({
  salesTrend: { status: "AVAILABLE", rows: [{ label: "January", value: 1000 }, { label: "February", value: 1500 }] },
  categoryWiseSales: { status: "AVAILABLE", rows: [{ label: "Electronics", value: 5000 }] },
  topProducts: {
    status: "AVAILABLE",
    rows: [
      { name: "Widget", value: 120 },
      { name: "Gadget", value: 90 }
    ]
  },
  lowStockProducts: { status: "AVAILABLE", rows: [{ name: "Bolt", stock: 2 }] }
});

const unavailableSections = (): ReportSections => ({
  salesTrend: { status: "UNAVAILABLE", reason: "not selected" },
  categoryWiseSales: { status: "UNAVAILABLE", reason: "call failed" },
  topProducts: { status: "UNAVAILABLE", reason: "no mapping" },
  lowStockProducts: { status: "UNAVAILABLE", reason: "no rows" }
});

const document = (overrides: Partial<ReportDocument> = {}): ReportDocument => ({
  applicationName: "Acme Store",
  date: "2026-08-23",
  businessSummary: "Yesterday's sales increased by 15%. The Electronics category performed best.",
  recommendations: ["Restock Bolt before the weekend.", "Promote Electronics while demand is high."],
  sections: availableSections(),
  salesTrendChart: null,
  categoryWiseSalesChart: null,
  ...overrides
});

test("produces a valid PDF containing all six sections in the architecture's order", async () => {
  const pdf = await readableRenderer.render(document());
  const content = textOf(pdf);

  assert.ok(isPdf(pdf));

  const headings = [
    "Business Summary",
    "Sales Trend",
    "Category Wise Sales",
    "Top 5 Products",
    "Low Stock Products",
    "Recommendations"
  ];

  let cursor = -1;
  for (const heading of headings) {
    const index = content.indexOf(heading, cursor + 1);

    assert.notEqual(index, -1, `expected the report to contain "${heading}"`);
    assert.ok(index > cursor, `expected "${heading}" to follow the previous section`);
    cursor = index;
  }
});

test("writes the header, the AI summary, the product rows and the recommendations", async () => {
  const content = textOf(await readableRenderer.render(document()));

  assert.ok(content.includes("Business Analytics Report"));
  assert.ok(content.includes("Acme Store"));
  assert.ok(content.includes("2026-08-23"));
  assert.ok(content.includes("Electronics category performed best"));
  assert.ok(content.includes("Widget"));
  assert.ok(content.includes("Gadget"));
  assert.ok(content.includes("Bolt"));
  assert.ok(content.includes("Restock Bolt before the weekend."));
});

test("prints \"No data available\" for each unavailable section without leaking its internal reason", async () => {
  const content = textOf(
    await readableRenderer.render(
      document({ sections: unavailableSections(), recommendations: [], businessSummary: "No summary." })
    )
  );

  const occurrences = content.split("No data available").length - 1;

  // Four data sections plus the empty recommendations list.
  assert.equal(occurrences, 5);
  assert.ok(!content.includes("call failed"));
  assert.ok(!content.includes("no mapping"));
  assert.ok(!content.includes("not selected"));
});

test("embeds real chart images rendered by chartjs-node-canvas", async () => {
  const charts = new ChartJsChartRenderer();
  const [bar, pie] = await Promise.all([
    charts.render({ type: "bar", title: "Sales Trend", datasetLabel: "Sales", labels: ["Jan"], values: [10] }),
    charts.render({ type: "pie", title: "Category Wise Sales", datasetLabel: "Sales", labels: ["A"], values: [10] })
  ]);

  const withCharts = await renderer.render(document({ salesTrendChart: bar, categoryWiseSalesChart: pie }));
  const withoutCharts = await renderer.render(document());

  assert.ok(isPdf(withCharts));
  assert.ok(withCharts.length > withoutCharts.length);
});

test("still produces a valid compressed PDF when nothing could be produced", async () => {
  const pdf = await renderer.render(
    document({ sections: unavailableSections(), recommendations: [], businessSummary: "No summary." })
  );

  assert.ok(isPdf(pdf));
});

test("renders a report whose sections are only partially available", async () => {
  const sections = availableSections();
  sections.topProducts = { status: "UNAVAILABLE", reason: "call failed" };

  const pdf = await renderer.render(document({ sections }));

  assert.ok(isPdf(pdf));
});

test("handles long text and many rows by paginating rather than throwing", async () => {
  const sections = availableSections();
  sections.lowStockProducts = {
    status: "AVAILABLE",
    rows: Array.from({ length: 120 }, (_, index) => ({ name: `Product number ${index}`, stock: index }))
  };

  const pdf = await renderer.render(
    document({
      sections,
      businessSummary: "Sales grew steadily. ".repeat(200),
      recommendations: Array.from({ length: 25 }, (_, index) => `Recommendation ${index} with some detail.`)
    })
  );

  assert.ok(isPdf(pdf));
});

test("renders product names and stock levels that are numeric strings or zero", async () => {
  const sections = availableSections();
  sections.topProducts = { status: "AVAILABLE", rows: [{ name: "4451", value: 0 }] };
  sections.lowStockProducts = { status: "AVAILABLE", rows: [{ name: "SKU-9", stock: 0 }] };

  const pdf = await renderer.render(document({ sections }));

  assert.ok(isPdf(pdf));
});

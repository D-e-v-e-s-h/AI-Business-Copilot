import assert from "node:assert/strict";
import test from "node:test";

import { MAX_RENDERABLE_SECTION_ROWS, TOP_PRODUCTS_LIMIT } from "../src/modules/reports/domain/entities/report.entity.js";
import {
  normalizeCategoryWiseSales,
  normalizeLowStockProducts,
  normalizeSalesTrend,
  normalizeTopProducts
} from "../src/modules/reports/domain/services/report-normalizer.service.js";

/**
 * Milestone 35 (D3) — the renderable-row limit.
 *
 * Milestone 33 bounded what one tool response may buffer and what may reach an
 * OpenAI prompt; neither bounds this path, so a permitted 2 MB response could
 * still become tens of thousands of Chart.js labels and PDFKit table rows.
 *
 * The approved decision is to mark the section UNAVAILABLE rather than shorten
 * it, preserving the Milestone 15 rule that a chart drawn from a silently
 * trimmed dataset misrepresents the business.
 */

/** A root-array response, the shape the normalizer's own suite uses. */
const pairs = (count: number): { label: string; value: number }[] =>
  Array.from({ length: count }, (_, index) => ({ label: `L${index}`, value: index }));

const named = (count: number): { name: string; stock: number }[] =>
  Array.from({ length: count }, (_, index) => ({ name: `P${index}`, stock: index }));

const LABEL_VALUE = { labelField: "label", valueField: "value" };
const NAME_VALUE = { nameField: "label", valueField: "value" };
const NAME_STOCK = { nameField: "name", stockField: "stock" };

test("the threshold is the approved value and sits far above any legitimate section", () => {
  assert.equal(MAX_RENDERABLE_SECTION_ROWS, 1_000);
  // A year of daily sales points is 365; the limit must not constrain that.
  assert.ok(MAX_RENDERABLE_SECTION_ROWS > 365);
});

/* -------------------------------------------------- exactly at the boundary */

test("a section exactly at the limit still renders", () => {
  const section = normalizeSalesTrend(pairs(MAX_RENDERABLE_SECTION_ROWS), LABEL_VALUE);

  assert.equal(section.status, "AVAILABLE");
  assert.equal(section.status === "AVAILABLE" && section.rows.length, MAX_RENDERABLE_SECTION_ROWS);
});

test("one row past the limit is refused, not trimmed", () => {
  const section = normalizeSalesTrend(pairs(MAX_RENDERABLE_SECTION_ROWS + 1), LABEL_VALUE);

  assert.equal(section.status, "UNAVAILABLE");
  // The decisive assertion: no `rows` at all. A shortened dataset would
  // misrepresent the business, which is the whole reason for this decision.
  assert.equal("rows" in section, false);
});

/* ------------------------------------------------ every rendered section */

test("each rendering-bound section is refused past the limit", () => {
  assert.equal(normalizeSalesTrend(pairs(50_000), LABEL_VALUE).status, "UNAVAILABLE");
  assert.equal(normalizeCategoryWiseSales(pairs(50_000), LABEL_VALUE).status, "UNAVAILABLE");
  assert.equal(normalizeLowStockProducts(named(50_000), NAME_STOCK).status, "UNAVAILABLE");
});

test("Top 5 Products ranks a large catalogue rather than refusing it", () => {
  // The limit bounds what a section *renders*, not what it read. Top products
  // always renders TOP_PRODUCTS_LIMIT rows however big the catalogue was, so a
  // 50 000-product response must still produce a ranking.
  const section = normalizeTopProducts(pairs(50_000), NAME_VALUE);

  assert.equal(section.status, "AVAILABLE");
  assert.equal(section.status === "AVAILABLE" && section.rows.length, TOP_PRODUCTS_LIMIT);
  // Still correctly ranked: highest value first.
  assert.equal(section.status === "AVAILABLE" && section.rows[0]!.value, 49_999);
});

/* ------------------------------------------------------- the other sections */

test("only the oversized section is lost; the rest of the report is unaffected", () => {
  const salesTrend = normalizeSalesTrend(pairs(12), LABEL_VALUE);
  const categoryWiseSales = normalizeCategoryWiseSales(pairs(6), LABEL_VALUE);
  const lowStockProducts = normalizeLowStockProducts(named(50_000), NAME_STOCK);

  assert.equal(lowStockProducts.status, "UNAVAILABLE");
  assert.equal(salesTrend.status, "AVAILABLE");
  assert.equal(categoryWiseSales.status, "AVAILABLE");
  assert.equal(salesTrend.status === "AVAILABLE" && salesTrend.rows.length, 12);
  assert.equal(categoryWiseSales.status === "AVAILABLE" && categoryWiseSales.rows.length, 6);
});

/* -------------------------------------------------------- the reason text */

test("the reason is internal diagnostic text naming the limit, not business data", () => {
  const section = normalizeLowStockProducts(named(2_500), NAME_STOCK);

  assert.equal(section.status, "UNAVAILABLE");

  const reason = section.status === "UNAVAILABLE" ? section.reason : "";
  assert.match(reason, /2500 rows/);
  assert.match(reason, /1000-row rendering limit/);
  // `reason` is rendered nowhere and never reaches OpenAI, but it must still
  // carry no row content — the same rule every other reason here follows.
  assert.ok(!reason.includes("P0"), "a reason must never carry a business value");
});

/* -------------------------------- pre-existing UNAVAILABLE causes still win */

test("an existing normalization failure is returned unchanged, not relabelled", () => {
  const broken = [{ label: "A", value: "not-a-number" }];
  const section = normalizeSalesTrend(broken, LABEL_VALUE);

  assert.equal(section.status, "UNAVAILABLE");
  assert.ok(!(section.status === "UNAVAILABLE" ? section.reason : "").includes("rendering limit"));
});

test("an empty section keeps its own reason rather than the limit's", () => {
  const section = normalizeSalesTrend([], LABEL_VALUE);

  assert.equal(section.status, "UNAVAILABLE");
  assert.ok(!(section.status === "UNAVAILABLE" ? section.reason : "").includes("rendering limit"));
});

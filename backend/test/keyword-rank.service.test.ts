import assert from "node:assert/strict";
import test from "node:test";

import type { Tool } from "../src/modules/ai/tools/domain/entities/tool.entity.js";
import { rankToolsByKeywordOverlap } from "../src/modules/ai/tools/domain/services/keyword-rank.service.js";
import { buildTool } from "../src/modules/integrations/domain/services/tool-generator.service.js";

const tool = (toolId: string, toolName: string, description: string, keywords: string[]): Tool => ({
  toolId,
  toolName,
  description,
  endpoint: "/x",
  method: "GET",
  parameters: [],
  keywords,
  applicationId: "app-1"
});

const lowStock = tool("tool-low", "getLowStockProducts", "Returns products below minimum stock", ["low", "stock"]);
const orders = tool("tool-orders", "listOrders", "Returns customer orders for a period", ["orders", "customer"]);
const invoices = tool("tool-invoices", "listInvoices", "Returns invoices", ["invoices"]);

test("ranks a natural-language question against tool metadata", () => {
  const ranking = rankToolsByKeywordOverlap([orders, lowStock, invoices], "Which products are low on stock?");

  assert.equal(ranking[0], "tool-low");
});

/**
 * The regression that motivated Milestone 24. The previous implementation asked
 * whether the whole message was a substring of the tool's concatenated
 * metadata, which a sentence never is — so every real question matched nothing
 * and the workflow fell back to the entire tool set.
 */
test("a whole sentence matches, where a substring test would have found nothing", () => {
  const sentence = "Which products are low on stock?";
  const haystack = [lowStock.toolName, lowStock.description, ...lowStock.keywords].join(" ").toLowerCase();

  assert.equal(haystack.includes(sentence.toLowerCase()), false, "precondition: the old substring test failed here");
  assert.deepEqual(rankToolsByKeywordOverlap([lowStock], sentence), ["tool-low"]);
});

test("orders by the number of distinct matching tokens, most first", () => {
  const ranking = rankToolsByKeywordOverlap([invoices, orders, lowStock], "low stock products");

  assert.deepEqual(ranking, ["tool-low"]);
  assert.deepEqual(rankToolsByKeywordOverlap([invoices, orders, lowStock], "orders and invoices"), [
    "tool-invoices",
    "tool-orders"
  ]);
});

test("repeating a word does not inflate a tool's score", () => {
  const repetitive = tool("tool-repeat", "stockStock", "stock stock stock stock stock", ["stock"]);
  const precise = tool("tool-precise", "getLowStockProducts", "Returns products below minimum stock", ["low", "stock"]);

  assert.deepEqual(rankToolsByKeywordOverlap([repetitive, precise], "low stock products"), [
    "tool-precise",
    "tool-repeat"
  ]);
});

test("splits camelCase in the query the same way the index was built", () => {
  assert.deepEqual(rankToolsByKeywordOverlap([lowStock, orders], "getLowStockProducts"), ["tool-low"]);
});

test("drops stopwords and one-character fragments rather than matching on them", () => {
  // "a", "of", "the" are stopwords; "is" survives tokenization but matches nothing here.
  assert.deepEqual(rankToolsByKeywordOverlap([orders, invoices], "the a of"), []);
});

test("tools matching nothing are omitted, so the vector half can still rank them", () => {
  assert.deepEqual(rankToolsByKeywordOverlap([orders, invoices], "stock"), []);
});

test("an empty or token-free query ranks nothing", () => {
  assert.deepEqual(rankToolsByKeywordOverlap([lowStock, orders], ""), []);
  assert.deepEqual(rankToolsByKeywordOverlap([lowStock, orders], "   !!!  "), []);
});

test("equal scores are broken by toolId so the ranking is deterministic", () => {
  const first = tool("tool-b", "listStock", "stock", ["stock"]);
  const second = tool("tool-a", "showStock", "stock", ["stock"]);

  assert.deepEqual(rankToolsByKeywordOverlap([first, second], "stock"), ["tool-a", "tool-b"]);
  assert.deepEqual(rankToolsByKeywordOverlap([second, first], "stock"), ["tool-a", "tool-b"]);
});

/**
 * The query tokenizer and the keyword builder are the same function by
 * construction (`tokenizeToolText`). This pins that they stay the same
 * function: a real generated tool must be findable by the words its own
 * generation produced.
 */
test("a generated tool is findable by the keywords its own generation produced", () => {
  const generated = buildTool(
    {
      operationId: "getLowStockProducts",
      summary: "Returns all products below minimum stock",
      method: "GET",
      path: "/products/low-stock",
      parameters: []
    },
    "app-1"
  );

  for (const keyword of generated.keywords) {
    assert.deepEqual(
      rankToolsByKeywordOverlap([generated], keyword),
      [generated.toolId],
      `generated keyword "${keyword}" should match its own tool`
    );
  }
});

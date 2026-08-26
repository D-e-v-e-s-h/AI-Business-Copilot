import assert from "node:assert/strict";
import test from "node:test";

import type { Tool } from "../src/modules/ai/tools/domain/entities/tool.entity.js";
import { buildToolEmbeddingText } from "../src/modules/ai/tools/domain/services/tool-embedding-text.service.js";

const tool: Tool = {
  toolId: "tool-1",
  toolName: "getLowStockProducts",
  description: "Returns all products below minimum stock",
  endpoint: "/internal/v2/products/low-stock",
  method: "GET",
  parameters: [{ name: "warehouseId", in: "query", required: true, type: "string" }],
  keywords: ["low", "stock", "products"],
  applicationId: "app-1"
};

test("embeds exactly toolName, description and keywords", () => {
  assert.equal(
    buildToolEmbeddingText(tool),
    "getLowStockProducts\nReturns all products below minimum stock\nlow stock products"
  );
});

/**
 * `endpoint` describes the customer's internal API surface — the same class of
 * detail the frozen Response Validation rule keeps out of user-facing text.
 * There is no reason to send it to an embedding endpoint either.
 */
test("never sends the endpoint, method or parameter names to the embedding model", () => {
  const text = buildToolEmbeddingText(tool);

  assert.equal(text.includes("/internal/v2/products/low-stock"), false);
  assert.equal(text.includes("GET"), false);
  assert.equal(text.includes("warehouseId"), false);
});

test("omits empty parts rather than emitting blank lines", () => {
  assert.equal(buildToolEmbeddingText({ ...tool, description: "   ", keywords: [] }), "getLowStockProducts");
});

test("is deterministic for the same tool", () => {
  assert.equal(buildToolEmbeddingText(tool), buildToolEmbeddingText({ ...tool }));
});

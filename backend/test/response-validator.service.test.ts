import assert from "node:assert/strict";
import test from "node:test";

import type { Tool } from "../src/modules/ai/tools/domain/entities/tool.entity.js";
import { isFinalResponseValid } from "../src/modules/ai/graph/domain/services/response-validator.service.js";

const tool: Tool = {
  toolId: "tool-1",
  toolName: "getLowStockProducts",
  description: "Returns all products below minimum stock",
  endpoint: "/products/low-stock",
  method: "GET",
  parameters: [],
  keywords: ["low", "stock"],
  applicationId: "app-1"
};

test("rejects a null or empty response", () => {
  assert.equal(isFinalResponseValid(null, []), false);
  assert.equal(isFinalResponseValid("", []), false);
  assert.equal(isFinalResponseValid("   ", []), false);
});

test("accepts a normal human-friendly response", () => {
  assert.equal(isFinalResponseValid("You currently have 3 products below minimum stock.", []), true);
});

test("rejects a response that leaks the selected tool's internal id or endpoint", () => {
  assert.equal(isFinalResponseValid("I called tool-1 to find out.", [tool]), false);
  assert.equal(isFinalResponseValid("Fetched from /products/low-stock for you.", [tool]), false);
});

test("rejects a response that leaks credential-shaped details", () => {
  assert.equal(isFinalResponseValid("Using Bearer abc123 I found your data.", []), false);
  assert.equal(isFinalResponseValid("Your api-key: xyz was used.", []), false);
});

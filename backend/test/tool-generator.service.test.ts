import assert from "node:assert/strict";
import test from "node:test";

import type { OpenApiOperation } from "../src/modules/integrations/domain/services/openapi-document.service.js";
import { buildTool, buildTools } from "../src/modules/integrations/domain/services/tool-generator.service.js";

const operation: OpenApiOperation = {
  operationId: "getLowStockProducts",
  method: "GET",
  path: "/products/low-stock",
  summary: "Returns all products below minimum stock",
  parameters: [{ name: "limit", in: "query", required: false, type: "integer" }]
};

test("builds a tool with the frozen Tool Registry metadata shape", () => {
  const tool = buildTool(operation, "integration-1");

  assert.equal(tool.toolName, "getLowStockProducts");
  assert.equal(tool.description, "Returns all products below minimum stock");
  assert.equal(tool.endpoint, "/products/low-stock");
  assert.equal(tool.method, "GET");
  assert.deepEqual(tool.parameters, operation.parameters);
  assert.equal(tool.applicationId, "integration-1");
  assert.equal(typeof tool.toolId, "string");
  assert.ok(tool.toolId.length > 0);
});

test("derives keywords from the tool name and description, lowercased and deduplicated", () => {
  const tool = buildTool(operation, "integration-1");

  assert.ok(tool.keywords.includes("low"));
  assert.ok(tool.keywords.includes("stock"));
  assert.ok(tool.keywords.includes("products"));
  assert.equal(tool.keywords.length, new Set(tool.keywords).size);
  assert.ok(tool.keywords.every((keyword) => keyword === keyword.toLowerCase()));
});

test("assigns a unique toolId to every generated tool", () => {
  const tools = buildTools([operation, { ...operation, operationId: "getOtherThing", path: "/other" }], "integration-1");

  assert.equal(tools.length, 2);
  assert.notEqual(tools[0]!.toolId, tools[1]!.toolId);
});

test("buildTools maps an empty operation list to an empty tool list", () => {
  assert.deepEqual(buildTools([], "integration-1"), []);
});

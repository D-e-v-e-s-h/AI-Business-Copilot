import assert from "node:assert/strict";
import test from "node:test";

import type { OpenApiOperation } from "../src/modules/integrations/domain/services/openapi-document.service.js";
import {
  buildTool,
  buildTools,
  computeToolId
} from "../src/modules/integrations/domain/services/tool-generator.service.js";

const anOperation = (overrides: Partial<OpenApiOperation> = {}): OpenApiOperation => ({
  operationId: "getLowStockProducts",
  method: "GET",
  path: "/products/low-stock",
  summary: "Returns all products below minimum stock",
  parameters: [],
  ...overrides
});

test("the same application, method and path always produce the same toolId", () => {
  assert.equal(computeToolId("app-1", "GET", "/products"), computeToolId("app-1", "GET", "/products"));
});

test("a different application produces a different toolId for the same endpoint", () => {
  assert.notEqual(computeToolId("app-1", "GET", "/products"), computeToolId("app-2", "GET", "/products"));
});

test("a different method produces a different toolId for the same path", () => {
  assert.notEqual(computeToolId("app-1", "GET", "/products"), computeToolId("app-1", "POST", "/products"));
});

test("a different path produces a different toolId", () => {
  assert.notEqual(computeToolId("app-1", "GET", "/products"), computeToolId("app-1", "GET", "/orders"));
});

test("method casing and surrounding whitespace are normalized", () => {
  const canonical = computeToolId("app-1", "GET", "/products");

  assert.equal(computeToolId("app-1", "get", "/products"), canonical);
  assert.equal(computeToolId("app-1", " Get ", "/products"), canonical);
});

test("path normalization ignores a trailing slash, duplicate slashes, and a missing leading slash", () => {
  const canonical = computeToolId("app-1", "GET", "/products/low-stock");

  assert.equal(computeToolId("app-1", "GET", "/products/low-stock/"), canonical);
  assert.equal(computeToolId("app-1", "GET", "/products//low-stock"), canonical);
  assert.equal(computeToolId("app-1", "GET", "products/low-stock"), canonical);
  assert.equal(computeToolId("app-1", "GET", "  /products/low-stock  "), canonical);
});

test("the root path normalizes to itself rather than being emptied", () => {
  assert.equal(computeToolId("app-1", "GET", "/"), computeToolId("app-1", "GET", "//"));
  assert.notEqual(computeToolId("app-1", "GET", "/"), computeToolId("app-1", "GET", "/products"));
});

test("a renamed path parameter is a different tool, because its required parameters differ", () => {
  assert.notEqual(computeToolId("app-1", "GET", "/products/{id}"), computeToolId("app-1", "GET", "/products/{productId}"));
});

test("the toolId is a stable, colon-free, non-empty string", () => {
  const toolId = computeToolId("app-1", "GET", "/products");

  assert.match(toolId, /^tool-[0-9a-f]{32}$/);
  assert.ok(!toolId.includes(":"));
});

test("regenerating an unchanged operation preserves its toolId (sectionToolMapping survives)", () => {
  const first = buildTool(anOperation(), "app-1");
  const second = buildTool(anOperation(), "app-1");

  assert.equal(first.toolId, second.toolId);
});

test("a changed summary or operationId does not change the toolId of the same endpoint", () => {
  // The Swagger changed (so the hash differs and tools are regenerated), but
  // the endpoint is the same one the report setting mapped.
  const before = buildTool(anOperation(), "app-1");
  const after = buildTool(
    anOperation({ operationId: "listLowStockProducts", summary: "Products under the reorder threshold" }),
    "app-1"
  );

  assert.equal(after.toolId, before.toolId);
  assert.notEqual(after.toolName, before.toolName);
});

test("a full regeneration keeps every surviving operation's toolId and gives new operations new ones", () => {
  const before = buildTools([anOperation(), anOperation({ method: "POST", path: "/products" })], "app-1");
  const after = buildTools(
    [
      anOperation(),
      anOperation({ method: "POST", path: "/products" }),
      anOperation({ method: "GET", path: "/orders", operationId: "listOrders" })
    ],
    "app-1"
  );

  assert.deepEqual(
    after.slice(0, 2).map((tool) => tool.toolId),
    before.map((tool) => tool.toolId)
  );
  assert.equal(new Set(after.map((tool) => tool.toolId)).size, 3);
});

test("a deleted operation's toolId simply disappears from the regenerated set", () => {
  const before = buildTools([anOperation(), anOperation({ method: "GET", path: "/orders" })], "app-1");
  const after = buildTools([anOperation()], "app-1");

  const removed = before[1]!.toolId;

  assert.equal(after.length, 1);
  assert.equal(after[0]!.toolId, before[0]!.toolId);
  assert.ok(!after.some((tool) => tool.toolId === removed));
});

test("distinct operations still receive distinct toolIds", () => {
  const tools = buildTools(
    [
      anOperation(),
      anOperation({ method: "POST", path: "/products" }),
      anOperation({ method: "GET", path: "/products/{id}" })
    ],
    "app-1"
  );

  assert.equal(new Set(tools.map((tool) => tool.toolId)).size, tools.length);
});

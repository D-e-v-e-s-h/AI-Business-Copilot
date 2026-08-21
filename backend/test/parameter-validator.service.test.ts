import assert from "node:assert/strict";
import test from "node:test";

import type { OpenApiParameter } from "../src/modules/ai/tools/domain/entities/tool.entity.js";
import { findMissingRequiredParameters } from "../src/modules/ai/graph/domain/services/parameter-validator.service.js";

const parameters: OpenApiParameter[] = [
  { name: "sku", in: "path", required: true, type: "string" },
  { name: "limit", in: "query", required: false, type: "number" }
];

test("returns required parameters that were not extracted", () => {
  assert.deepEqual(findMissingRequiredParameters(parameters, {}), ["sku"]);
});

test("treats null and empty-string values as missing", () => {
  assert.deepEqual(findMissingRequiredParameters(parameters, { sku: null }), ["sku"]);
  assert.deepEqual(findMissingRequiredParameters(parameters, { sku: "" }), ["sku"]);
});

test("returns an empty array once all required parameters are present", () => {
  assert.deepEqual(findMissingRequiredParameters(parameters, { sku: "ABC-123" }), []);
});

test("never flags optional parameters as missing", () => {
  assert.deepEqual(findMissingRequiredParameters(parameters, { sku: "ABC-123" }), []);
  assert.deepEqual(findMissingRequiredParameters([{ name: "limit", in: "query", required: false, type: "number" }], {}), []);
});

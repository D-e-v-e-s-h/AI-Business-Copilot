import assert from "node:assert/strict";
import test from "node:test";

import {
  extractOperations,
  InvalidOpenApiDocumentError,
  parseOpenApiDocument
} from "../src/modules/integrations/domain/services/openapi-document.service.js";

const validDocument = {
  openapi: "3.0.3",
  info: { title: "Inventory API", version: "1.0.0" },
  paths: {
    "/products/low-stock": {
      get: {
        operationId: "getLowStockProducts",
        summary: "Returns all products below minimum stock",
        parameters: [{ name: "limit", in: "query", required: false, schema: { type: "integer" } }]
      }
    },
    "/products/{id}": {
      get: {
        summary: "Get a product",
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }]
      },
      patch: {
        summary: "Update a product",
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
        requestBody: { required: true, content: {} }
      }
    }
  }
};

test("accepts a valid OpenAPI 3.x document", () => {
  const document = parseOpenApiDocument(validDocument);

  assert.equal(document.openapi, "3.0.3");
});

test("rejects a non-object document", () => {
  assert.throws(() => parseOpenApiDocument("not-an-object"), InvalidOpenApiDocumentError);
  assert.throws(() => parseOpenApiDocument(null), InvalidOpenApiDocumentError);
});

test("rejects a Swagger 2.0 document with a clear, distinguishing message", () => {
  assert.throws(
    () => parseOpenApiDocument({ swagger: "2.0", info: {}, paths: {} }),
    (error: unknown) => {
      assert.ok(error instanceof InvalidOpenApiDocumentError);
      assert.match(error.message, /Swagger 2\.0/);
      return true;
    }
  );
});

test("rejects a document missing the required openapi field", () => {
  assert.throws(() => parseOpenApiDocument({ info: {}, paths: {} }), InvalidOpenApiDocumentError);
});

test("rejects an unsupported OpenAPI version", () => {
  assert.throws(
    () => parseOpenApiDocument({ openapi: "4.0.0", paths: {} }),
    (error: unknown) => {
      assert.ok(error instanceof InvalidOpenApiDocumentError);
      assert.match(error.message, /Unsupported OpenAPI version/);
      return true;
    }
  );
});

test("tolerates unknown/vendor fields in an otherwise valid document (does not reject unknown keys)", () => {
  const document = parseOpenApiDocument({
    ...validDocument,
    servers: [{ url: "https://api.example.com" }],
    "x-vendor-extension": { anything: true }
  });

  assert.equal(document.openapi, "3.0.3");
});

test("extracts one operation per HTTP method defined on each path, with explicit operationId preserved", () => {
  const document = parseOpenApiDocument(validDocument);
  const operations = extractOperations(document);

  assert.equal(operations.length, 3);

  const lowStock = operations.find((op) => op.path === "/products/low-stock");
  assert.ok(lowStock);
  assert.equal(lowStock.operationId, "getLowStockProducts");
  assert.equal(lowStock.method, "GET");
  assert.equal(lowStock.summary, "Returns all products below minimum stock");
  assert.deepEqual(lowStock.parameters, [{ name: "limit", in: "query", required: false, type: "integer" }]);
});

test("synthesizes a deterministic operationId when one is not provided", () => {
  const document = parseOpenApiDocument(validDocument);
  const operations = extractOperations(document);

  const getProduct = operations.find((op) => op.path === "/products/{id}" && op.method === "GET");
  assert.ok(getProduct);
  assert.equal(getProduct.operationId, "getProductsId");
});

test("appends a synthetic body parameter when requestBody is present", () => {
  const document = parseOpenApiDocument(validDocument);
  const operations = extractOperations(document);

  const patchProduct = operations.find((op) => op.path === "/products/{id}" && op.method === "PATCH");
  assert.ok(patchProduct);
  assert.deepEqual(patchProduct.parameters, [
    { name: "id", in: "path", required: true, type: "string" },
    { name: "body", in: "body", required: true, type: "object" }
  ]);
});

test("skips $ref parameter objects instead of crashing", () => {
  const document = parseOpenApiDocument({
    openapi: "3.0.0",
    paths: {
      "/widgets": {
        get: {
          operationId: "listWidgets",
          parameters: [{ $ref: "#/components/parameters/PageParam" }, { name: "q", in: "query", required: false, schema: { type: "string" } }]
        }
      }
    }
  });

  const operations = extractOperations(document);

  assert.equal(operations.length, 1);
  assert.deepEqual(operations[0]!.parameters, [{ name: "q", in: "query", required: false, type: "string" }]);
});

test("defaults a parameter's type to \"unknown\" when no schema is present", () => {
  const document = parseOpenApiDocument({
    openapi: "3.0.0",
    paths: {
      "/widgets": {
        get: { operationId: "listWidgets", parameters: [{ name: "q", in: "query", required: false }] }
      }
    }
  });

  const operations = extractOperations(document);

  assert.deepEqual(operations[0]!.parameters, [{ name: "q", in: "query", required: false, type: "unknown" }]);
});

test("returns an empty operation list for a document with no paths", () => {
  const document = parseOpenApiDocument({ openapi: "3.0.0", paths: {} });

  assert.deepEqual(extractOperations(document), []);
});

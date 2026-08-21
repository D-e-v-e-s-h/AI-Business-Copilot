import assert from "node:assert/strict";
import test from "node:test";

import { computeSwaggerHash } from "../src/modules/integrations/domain/services/swagger-hash.service.js";

test("produces the same hash for the same document regardless of key order", () => {
  const documentA = { openapi: "3.0.0", info: { title: "A", version: "1.0" }, paths: {} };
  const documentB = { paths: {}, info: { version: "1.0", title: "A" }, openapi: "3.0.0" };

  assert.equal(computeSwaggerHash(documentA), computeSwaggerHash(documentB));
});

test("produces the same hash for nested objects/arrays regardless of key order", () => {
  const documentA = { paths: { "/a": { get: { operationId: "getA", parameters: [{ name: "id", in: "path" }] } } } };
  const documentB = { paths: { "/a": { get: { parameters: [{ in: "path", name: "id" }], operationId: "getA" } } } };

  assert.equal(computeSwaggerHash(documentA), computeSwaggerHash(documentB));
});

test("produces different hashes for logically different documents", () => {
  const documentA = { openapi: "3.0.0", paths: { "/a": {} } };
  const documentB = { openapi: "3.0.0", paths: { "/b": {} } };

  assert.notEqual(computeSwaggerHash(documentA), computeSwaggerHash(documentB));
});

test("is a stable, repeatable SHA-256 hex digest", () => {
  const document = { openapi: "3.0.0", paths: {} };

  const first = computeSwaggerHash(document);
  const second = computeSwaggerHash(document);

  assert.equal(first, second);
  assert.match(first, /^[a-f0-9]{64}$/);
});

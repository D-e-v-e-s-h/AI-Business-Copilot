import assert from "node:assert/strict";
import test from "node:test";

import {
  dotProduct,
  normalizeVector,
  rankToolIdsBySimilarity
} from "../src/modules/ai/tools/domain/services/vector-similarity.service.js";

const vector = (...values: number[]): Float32Array => Float32Array.from(values);

const magnitude = (values: Float32Array): number =>
  Math.sqrt([...values].reduce((total, value) => total + value * value, 0));

test("normalizeVector scales to unit length and keeps direction", () => {
  const normalized = normalizeVector(vector(3, 4))!;

  assert.ok(Math.abs(magnitude(normalized) - 1) < 1e-6);
  assert.ok(Math.abs(normalized[0]! - 0.6) < 1e-6);
  assert.ok(Math.abs(normalized[1]! - 0.8) < 1e-6);
});

test("normalizeVector leaves an already-unit vector unchanged", () => {
  const normalized = normalizeVector(vector(1, 0, 0))!;

  assert.deepEqual([...normalized], [1, 0, 0]);
});

test("normalizeVector returns null rather than NaN for an unusable vector", () => {
  assert.equal(normalizeVector(vector(0, 0, 0)), null);
  assert.equal(normalizeVector(vector(Number.NaN, 1)), null);
  assert.equal(normalizeVector(vector(Number.POSITIVE_INFINITY, 1)), null);
  assert.equal(normalizeVector(new Float32Array()), null);
});

test("dotProduct computes cosine similarity for unit vectors", () => {
  assert.equal(dotProduct(vector(1, 0), vector(1, 0)), 1);
  assert.equal(dotProduct(vector(1, 0), vector(0, 1)), 0);
  assert.equal(dotProduct(vector(1, 0), vector(-1, 0)), -1);
});

test("dotProduct scores mismatched lengths as 0 instead of throwing", () => {
  assert.equal(dotProduct(vector(1, 0, 0), vector(1, 0)), 0);
});

test("rankToolIdsBySimilarity orders by similarity, most similar first", () => {
  const vectors = new Map([
    ["tool-far", normalizeVector(vector(0, 1))!],
    ["tool-near", normalizeVector(vector(1, 0.1))!],
    ["tool-mid", normalizeVector(vector(1, 1))!]
  ]);

  assert.deepEqual(rankToolIdsBySimilarity(["tool-far", "tool-near", "tool-mid"], vectors, vector(1, 0)), [
    "tool-near",
    "tool-mid",
    "tool-far"
  ]);
});

/**
 * The join that makes a stale vector set harmless (decision 8): scoring is
 * driven by the live tool set, so vectors for deleted tools are unreachable and
 * tools without vectors are simply left to the keyword half.
 */
test("a tool with no vector is omitted rather than scored", () => {
  const vectors = new Map([["tool-a", normalizeVector(vector(1, 0))!]]);

  assert.deepEqual(rankToolIdsBySimilarity(["tool-a", "tool-missing"], vectors, vector(1, 0)), ["tool-a"]);
});

test("a vector whose tool no longer exists is never returned", () => {
  const vectors = new Map([
    ["tool-a", normalizeVector(vector(1, 0))!],
    ["tool-deleted", normalizeVector(vector(1, 0))!]
  ]);

  assert.deepEqual(rankToolIdsBySimilarity(["tool-a"], vectors, vector(1, 0)), ["tool-a"]);
});

test("equal similarities are broken by toolId so the ranking is deterministic", () => {
  const vectors = new Map([
    ["tool-b", normalizeVector(vector(1, 0))!],
    ["tool-a", normalizeVector(vector(1, 0))!]
  ]);

  assert.deepEqual(rankToolIdsBySimilarity(["tool-b", "tool-a"], vectors, vector(1, 0)), ["tool-a", "tool-b"]);
  assert.deepEqual(rankToolIdsBySimilarity(["tool-a", "tool-b"], vectors, vector(1, 0)), ["tool-a", "tool-b"]);
});

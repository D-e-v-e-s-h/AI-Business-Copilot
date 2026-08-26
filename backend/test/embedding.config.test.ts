import assert from "node:assert/strict";
import test from "node:test";

import {
  DEFAULT_OPENAI_EMBEDDING_DIMENSIONS,
  DEFAULT_OPENAI_EMBEDDING_MODEL,
  MAX_OPENAI_EMBEDDING_DIMENSIONS,
  embeddingDimensionsSchema,
  embeddingModelSchema
} from "../src/config/embedding.js";

test("the embedding model defaults to the approved model", () => {
  assert.equal(embeddingModelSchema.parse(undefined), "text-embedding-3-small");
  assert.equal(DEFAULT_OPENAI_EMBEDDING_MODEL, "text-embedding-3-small");
});

test("the embedding model can be overridden and is trimmed", () => {
  assert.equal(embeddingModelSchema.parse("  text-embedding-3-large  "), "text-embedding-3-large");
});

test("a blank embedding model is rejected rather than silently defaulting", () => {
  assert.equal(embeddingModelSchema.safeParse("   ").success, false);
});

test("dimensions default to the approved 256", () => {
  assert.equal(embeddingDimensionsSchema.parse(undefined), 256);
  assert.equal(DEFAULT_OPENAI_EMBEDDING_DIMENSIONS, 256);
});

test("dimensions coerce the string an environment variable provides", () => {
  assert.equal(embeddingDimensionsSchema.parse("512"), 512);
  assert.equal(embeddingDimensionsSchema.parse(MAX_OPENAI_EMBEDDING_DIMENSIONS), MAX_OPENAI_EMBEDDING_DIMENSIONS);
});

test("dimensions that no embedding model could serve are rejected", () => {
  for (const value of [0, -1, 1.5, MAX_OPENAI_EMBEDDING_DIMENSIONS + 1, "abc"]) {
    assert.equal(
      embeddingDimensionsSchema.safeParse(value).success,
      false,
      `expected ${String(value)} to be rejected`
    );
  }
});

import assert from "node:assert/strict";
import test from "node:test";

import { OpenAiToolEmbedder, type EmbeddingsClient } from "../src/infrastructure/llm/openai-tool-embedder.js";

type Request = { model: string; input: string[]; dimensions?: number };

const client = (
  respond: (request: Request) => { data: Array<{ index: number; embedding: number[] }> }
): EmbeddingsClient & { requests: Request[] } => {
  const requests: Request[] = [];

  return {
    requests,
    embeddings: {
      create: async (request: Request) => {
        requests.push(request);

        return respond(request);
      }
    }
  };
};

const sequential = (request: Request) => ({
  data: request.input.map((_text, index) => ({ index, embedding: [index, 0, 0] }))
});

test("sends the configured model and dimensions", async () => {
  const fake = client(sequential);
  await new OpenAiToolEmbedder(fake, "text-embedding-3-small", 3).embed(["a"]);

  assert.deepEqual(fake.requests, [{ model: "text-embedding-3-small", input: ["a"], dimensions: 3 }]);
});

test("returns one Float32Array per input, in input order", async () => {
  const vectors = await new OpenAiToolEmbedder(client(sequential), "m", 3).embed(["a", "b", "c"]);

  assert.equal(vectors.length, 3);
  assert.ok(vectors[0] instanceof Float32Array);
  assert.deepEqual(vectors.map((vector) => vector[0]), [0, 1, 2]);
});

/**
 * The API documents `index` as the position of the input each embedding
 * belongs to. Sorting by it rather than trusting array order is what stops a
 * vector being attached to the wrong tool.
 */
test("reorders an out-of-order response by its index field", async () => {
  const fake = client(() => ({
    data: [
      { index: 2, embedding: [2, 0, 0] },
      { index: 0, embedding: [0, 0, 0] },
      { index: 1, embedding: [1, 0, 0] }
    ]
  }));

  const vectors = await new OpenAiToolEmbedder(fake, "m", 3).embed(["a", "b", "c"]);

  assert.deepEqual(vectors.map((vector) => vector[0]), [0, 1, 2]);
});

test("embedding nothing makes no request at all", async () => {
  const fake = client(sequential);

  assert.deepEqual(await new OpenAiToolEmbedder(fake, "m", 3).embed([]), []);
  assert.equal(fake.requests.length, 0);
});

test("chunks large batches into bounded requests covering every input, in order", async () => {
  const fake = client(sequential);
  const texts = Array.from({ length: 250 }, (_value, index) => `tool-${index}`);

  const vectors = await new OpenAiToolEmbedder(fake, "m", 3).embed(texts);

  assert.equal(vectors.length, 250);
  assert.deepEqual(fake.requests.map((request) => request.input.length), [96, 96, 58]);
  assert.deepEqual(fake.requests.flatMap((request) => request.input), texts);
});

test("rejects rather than returning fewer vectors than inputs", async () => {
  const fake = client(() => ({ data: [{ index: 0, embedding: [1, 0, 0] }] }));

  await assert.rejects(
    () => new OpenAiToolEmbedder(fake, "m", 3).embed(["a", "b"]),
    /unexpected number of embeddings/
  );
});

test("rejects an embedding of the wrong dimension count", async () => {
  const fake = client(() => ({ data: [{ index: 0, embedding: [1, 0] }] }));

  await assert.rejects(() => new OpenAiToolEmbedder(fake, "m", 3).embed(["a"]), /malformed embedding/);
});

test("rejects a response with duplicate or missing indexes", async () => {
  const fake = client(() => ({
    data: [
      { index: 0, embedding: [1, 0, 0] },
      { index: 0, embedding: [1, 0, 0] }
    ]
  }));

  await assert.rejects(() => new OpenAiToolEmbedder(fake, "m", 3).embed(["a", "b"]), /malformed embedding/);
});

test("rejects a response that is not an array", async () => {
  const fake = client(() => ({ data: undefined as unknown as Array<{ index: number; embedding: number[] }> }));

  await assert.rejects(() => new OpenAiToolEmbedder(fake, "m", 3).embed(["a"]), /unexpected number of embeddings/);
});

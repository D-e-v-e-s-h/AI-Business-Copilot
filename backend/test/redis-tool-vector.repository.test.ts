import assert from "node:assert/strict";
import test from "node:test";

import { RedisToolVectorRepository } from "../src/infrastructure/redis/tool-vector.repository.js";
import { FakeRedis } from "./helpers/redis.js";

const set = (vectors: Array<[string, number[]]>, model = "text-embedding-3-small", dimensions = 3) => ({
  model,
  dimensions,
  vectors: new Map(vectors.map(([toolId, values]) => [toolId, Float32Array.from(values)]))
});

test("round-trips a vector set through Redis", async () => {
  const redis = new FakeRedis();
  const repository = new RedisToolVectorRepository(redis);

  await repository.save("app-1", set([["tool-a", [0.5, -0.25, 0.125]]]));
  const loaded = await repository.get("app-1");

  assert.equal(loaded?.model, "text-embedding-3-small");
  assert.equal(loaded?.dimensions, 3);
  assert.deepEqual([...loaded!.vectors.get("tool-a")!], [0.5, -0.25, 0.125]);
});

test("stores vectors under a key separate from the tool set", async () => {
  const redis = new FakeRedis();
  await new RedisToolVectorRepository(redis).save("app-1", set([["tool-a", [1, 0, 0]]]));

  assert.deepEqual(redis.keys(), ["tool-vectors:app-1"]);
  assert.equal(redis.keys().includes("tools:app-1"), false);
});

test("an application with no stored vectors reads as null", async () => {
  assert.equal(await new RedisToolVectorRepository(new FakeRedis()).get("app-1"), null);
});

test("vectors are scoped per application in both directions", async () => {
  const redis = new FakeRedis();
  const repository = new RedisToolVectorRepository(redis);

  await repository.save("app-1", set([["tool-a", [1, 0, 0]]]));
  await repository.save("app-2", set([["tool-b", [0, 1, 0]]]));

  assert.deepEqual([...(await repository.get("app-1"))!.vectors.keys()], ["tool-a"]);
  assert.deepEqual([...(await repository.get("app-2"))!.vectors.keys()], ["tool-b"]);
});

test("save replaces the previous set rather than merging into it", async () => {
  const repository = new RedisToolVectorRepository(new FakeRedis());

  await repository.save("app-1", set([["tool-old", [1, 0, 0]]]));
  await repository.save("app-1", set([["tool-new", [0, 1, 0]]]));

  assert.deepEqual([...(await repository.get("app-1"))!.vectors.keys()], ["tool-new"]);
});

test("removeByApplication clears only that application's vectors", async () => {
  const repository = new RedisToolVectorRepository(new FakeRedis());

  await repository.save("app-1", set([["tool-a", [1, 0, 0]]]));
  await repository.save("app-2", set([["tool-b", [0, 1, 0]]]));
  await repository.removeByApplication("app-1");

  assert.equal(await repository.get("app-1"), null);
  assert.notEqual(await repository.get("app-2"), null);
});

test("removing an application that has no vectors is a no-op", async () => {
  await new RedisToolVectorRepository(new FakeRedis()).removeByApplication("app-1");
});

/**
 * Corruption must degrade to "no vectors" — which ranks on keywords and
 * re-indexes itself — never to an exception on a chat turn.
 */
test("an unparseable blob reads as null instead of throwing", async () => {
  const redis = new FakeRedis();
  await redis.set("tool-vectors:app-1", "{not json");

  assert.equal(await new RedisToolVectorRepository(redis).get("app-1"), null);
});

test("a structurally wrong blob reads as null", async () => {
  const redis = new FakeRedis();
  const repository = new RedisToolVectorRepository(redis);

  for (const blob of [
    JSON.stringify({ vectors: {} }),
    JSON.stringify({ model: 1, dimensions: 3, vectors: {} }),
    JSON.stringify({ model: "m", dimensions: 0, vectors: {} }),
    JSON.stringify({ model: "m", dimensions: 1.5, vectors: {} }),
    JSON.stringify({ model: "m", dimensions: 3, vectors: null })
  ]) {
    await redis.set("tool-vectors:app-1", blob);
    assert.equal(await repository.get("app-1"), null, `should reject ${blob}`);
  }
});

test("a vector of the wrong length is dropped while the rest of the set survives", async () => {
  const redis = new FakeRedis();
  const repository = new RedisToolVectorRepository(redis);

  await repository.save("app-1", set([["tool-good", [1, 0, 0]]]));

  const stored = JSON.parse((await redis.get("tool-vectors:app-1"))!) as {
    vectors: Record<string, string>;
  };
  stored.vectors["tool-truncated"] = Buffer.from([1, 2, 3]).toString("base64");
  await redis.set("tool-vectors:app-1", JSON.stringify(stored));

  const loaded = await repository.get("app-1");

  assert.deepEqual([...loaded!.vectors.keys()], ["tool-good"]);
});

test("a vector containing a non-finite value is dropped", async () => {
  const redis = new FakeRedis();
  const repository = new RedisToolVectorRepository(redis);

  const buffer = Buffer.allocUnsafe(12);
  buffer.writeFloatLE(Number.NaN, 0);
  buffer.writeFloatLE(1, 4);
  buffer.writeFloatLE(1, 8);

  await redis.set(
    "tool-vectors:app-1",
    JSON.stringify({ model: "m", dimensions: 3, vectors: { "tool-nan": buffer.toString("base64") } })
  );

  assert.deepEqual([...(await repository.get("app-1"))!.vectors.keys()], []);
});

/**
 * Encoding is explicitly little-endian rather than a raw Float32Array view, so
 * a set written on one host decodes identically on another.
 */
test("vectors are encoded little-endian, independent of host byte order", async () => {
  const redis = new FakeRedis();
  await new RedisToolVectorRepository(redis).save("app-1", set([["tool-a", [1]]], "m", 1));

  const stored = JSON.parse((await redis.get("tool-vectors:app-1"))!) as { vectors: Record<string, string> };

  assert.deepEqual([...Buffer.from(stored.vectors["tool-a"]!, "base64")], [0x00, 0x00, 0x80, 0x3f]);
});

test("an empty vector set round-trips as an empty map, not as null", async () => {
  const repository = new RedisToolVectorRepository(new FakeRedis());

  await repository.save("app-1", set([]));
  const loaded = await repository.get("app-1");

  assert.notEqual(loaded, null);
  assert.equal(loaded!.vectors.size, 0);
});

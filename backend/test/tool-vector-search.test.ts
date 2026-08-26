import assert from "node:assert/strict";
import test from "node:test";

import type { Tool } from "../src/modules/ai/tools/domain/entities/tool.entity.js";
import type { ToolEmbedder } from "../src/modules/ai/tools/domain/ports/tool-embedder.js";
import type {
  ToolVectorRepository,
  ToolVectorSet
} from "../src/modules/ai/tools/domain/repository/tool-vector.repository.js";
import { buildToolEmbeddingText } from "../src/modules/ai/tools/domain/services/tool-embedding-text.service.js";
import { ToolVectorSearch } from "../src/modules/ai/tools/usecase/tool-vector-search.js";
import { silenceConsoleError } from "./helpers/console.js";

const tool = (toolId: string, toolName: string): Tool => ({
  toolId,
  toolName,
  description: `${toolName} description`,
  endpoint: `/${toolId}`,
  method: "GET",
  parameters: [],
  keywords: [toolName],
  applicationId: "app-1"
});

const toolA = tool("tool-a", "listOrders");
const toolB = tool("tool-b", "listInvoices");

const memoryRepository = (): ToolVectorRepository & { store: Map<string, ToolVectorSet> } => {
  const store = new Map<string, ToolVectorSet>();

  return {
    store,
    get: async (applicationId) => store.get(applicationId) ?? null,
    save: async (applicationId, vectorSet) => {
      store.set(applicationId, vectorSet);
    },
    removeByApplication: async (applicationId) => {
      store.delete(applicationId);
    }
  };
};

/** Deterministic stand-in: each text becomes a vector pointing at its own axis. */
const fakeEmbedder = (
  axisOf: (text: string) => number,
  options: { model?: string; dimensions?: number } = {}
): ToolEmbedder & { calls: string[][] } => {
  const dimensions = options.dimensions ?? 4;
  const calls: string[][] = [];

  return {
    calls,
    model: options.model ?? "fake-model",
    dimensions,
    embed: async (texts) => {
      calls.push([...texts]);

      return texts.map((text) => {
        const vector = new Float32Array(dimensions);
        vector[axisOf(text) % dimensions] = 1;

        return vector;
      });
    }
  };
};

const rejectingEmbedder = (): ToolEmbedder => ({
  model: "fake-model",
  dimensions: 4,
  embed: async () => {
    throw new Error("openai unavailable");
  }
});

test("index stores one normalized vector per tool, keyed by toolId", async () => {
  const repository = memoryRepository();
  const embedder = fakeEmbedder((text) => (text.includes("listOrders") ? 0 : 1));

  await new ToolVectorSearch(repository, embedder).index("app-1", [toolA, toolB]);

  const stored = repository.store.get("app-1")!;
  assert.deepEqual([...stored.vectors.keys()], ["tool-a", "tool-b"]);
  assert.equal(stored.model, "fake-model");
  assert.equal(stored.dimensions, 4);
});

test("index embeds exactly the canonical tool text", async () => {
  const embedder = fakeEmbedder(() => 0);

  await new ToolVectorSearch(memoryRepository(), embedder).index("app-1", [toolA, toolB]);

  assert.deepEqual(embedder.calls, [[buildToolEmbeddingText(toolA), buildToolEmbeddingText(toolB)]]);
});

test("index replaces the previous set rather than merging into it", async () => {
  const repository = memoryRepository();
  const search = new ToolVectorSearch(repository, fakeEmbedder(() => 0));

  await search.index("app-1", [toolA]);
  await search.index("app-1", [toolB]);

  assert.deepEqual([...repository.store.get("app-1")!.vectors.keys()], ["tool-b"]);
});

test("indexing an empty tool set clears the application's vectors", async () => {
  const repository = memoryRepository();
  const search = new ToolVectorSearch(repository, fakeEmbedder(() => 0));

  await search.index("app-1", [toolA]);
  await search.index("app-1", []);

  assert.equal(repository.store.has("app-1"), false);
});

/**
 * Decision 6: tools are the product, vectors are an optimisation. An embedding
 * failure must never propagate, and must leave "no vectors" rather than a stale
 * set describing a tool set that has already been replaced.
 */
test("index never rejects when embedding fails, and discards any previous set", async () => {
  const restore = silenceConsoleError();

  try {
    const repository = memoryRepository();

    await new ToolVectorSearch(repository, fakeEmbedder(() => 0)).index("app-1", [toolA]);
    assert.equal(repository.store.has("app-1"), true);

    await new ToolVectorSearch(repository, rejectingEmbedder()).index("app-1", [toolB]);

    assert.equal(repository.store.has("app-1"), false);
  } finally {
    restore();
  }
});

test("index never rejects when the vector store is unwritable", async () => {
  const restore = silenceConsoleError();

  try {
    const repository: ToolVectorRepository = {
      get: async () => null,
      save: async () => {
        throw new Error("redis down");
      },
      removeByApplication: async () => {
        throw new Error("redis down");
      }
    };

    await new ToolVectorSearch(repository, fakeEmbedder(() => 0)).index("app-1", [toolA]);
  } finally {
    restore();
  }
});

test("index logs identifiers and the error message only — never tool metadata", async () => {
  const messages: unknown[][] = [];
  const restore = silenceConsoleError((...args) => messages.push(args));

  try {
    await new ToolVectorSearch(memoryRepository(), rejectingEmbedder()).index("app-1", [toolA]);
  } finally {
    restore();
  }

  const logged = messages.flat().map(String).join(" ");

  assert.ok(logged.includes("app-1"));
  assert.ok(logged.includes("openai unavailable"));
  assert.equal(logged.includes("listOrders"), false);
  assert.equal(logged.includes("/tool-a"), false);
});

test("rank orders tools by similarity to the query", async () => {
  const repository = memoryRepository();
  const embedder = fakeEmbedder((text) => (text.includes("Orders") || text.includes("orders") ? 0 : 1));
  const search = new ToolVectorSearch(repository, embedder);

  await search.index("app-1", [toolA, toolB]);
  const { ranking, missingVectors } = await search.rank("app-1", "show me orders", [toolA, toolB]);

  assert.equal(missingVectors, false);
  assert.deepEqual(ranking, ["tool-a", "tool-b"]);
});

test("rank reports missing vectors when the application has never been indexed", async () => {
  const search = new ToolVectorSearch(memoryRepository(), fakeEmbedder(() => 0));

  assert.deepEqual(await search.rank("app-1", "orders", [toolA]), { ranking: null, missingVectors: true });
});

test("rank treats a set from another model or dimension count as missing, not as noise", async () => {
  const repository = memoryRepository();

  await new ToolVectorSearch(repository, fakeEmbedder(() => 0, { model: "old-model" })).index("app-1", [toolA]);
  const otherModel = await new ToolVectorSearch(repository, fakeEmbedder(() => 0, { model: "new-model" })).rank(
    "app-1",
    "orders",
    [toolA]
  );

  assert.deepEqual(otherModel, { ranking: null, missingVectors: true });

  await new ToolVectorSearch(repository, fakeEmbedder(() => 0, { dimensions: 4 })).index("app-2", [toolA]);
  const otherDimensions = await new ToolVectorSearch(repository, fakeEmbedder(() => 0, { dimensions: 8 })).rank(
    "app-2",
    "orders",
    [toolA]
  );

  assert.deepEqual(otherDimensions, { ranking: null, missingVectors: true });
});

/**
 * The distinction that stops a pointless backfill: a failed query embedding or
 * an unreachable Redis is not something re-indexing would fix.
 */
test("rank reports an unavailable ranking without asking for a backfill when the query cannot be embedded", async () => {
  const restore = silenceConsoleError();

  try {
    const repository = memoryRepository();
    await new ToolVectorSearch(repository, fakeEmbedder(() => 0)).index("app-1", [toolA]);

    const result = await new ToolVectorSearch(repository, {
      model: "fake-model",
      dimensions: 4,
      embed: async () => {
        throw new Error("openai unavailable");
      }
    }).rank("app-1", "orders", [toolA]);

    assert.deepEqual(result, { ranking: null, missingVectors: false });
  } finally {
    restore();
  }
});

test("rank never rejects when the vector store is unreadable, and asks for no backfill", async () => {
  const restore = silenceConsoleError();

  try {
    const repository: ToolVectorRepository = {
      get: async () => {
        throw new Error("redis down");
      },
      save: async () => undefined,
      removeByApplication: async () => undefined
    };

    assert.deepEqual(await new ToolVectorSearch(repository, fakeEmbedder(() => 0)).rank("app-1", "orders", [toolA]), {
      ranking: null,
      missingVectors: false
    });
  } finally {
    restore();
  }
});

test("rank does nothing for an empty candidate set or an empty query", async () => {
  const embedder = fakeEmbedder(() => 0);
  const search = new ToolVectorSearch(memoryRepository(), embedder);

  assert.deepEqual(await search.rank("app-1", "orders", []), { ranking: null, missingVectors: false });
  assert.deepEqual(await search.rank("app-1", "   ", [toolA]), { ranking: null, missingVectors: false });
  assert.equal(embedder.calls.length, 0);
});

test("vectors are stored and ranked per application, never across them", async () => {
  const repository = memoryRepository();
  const search = new ToolVectorSearch(repository, fakeEmbedder(() => 0));

  await search.index("app-1", [toolA]);

  assert.deepEqual(await search.rank("app-2", "orders", [toolA]), { ranking: null, missingVectors: true });
  assert.deepEqual([...repository.store.keys()], ["app-1"]);
});

test("a tool with no stored vector is left to the keyword half rather than ranked", async () => {
  const repository = memoryRepository();
  const search = new ToolVectorSearch(repository, fakeEmbedder(() => 0));

  await search.index("app-1", [toolA]);
  const { ranking } = await search.rank("app-1", "orders", [toolA, toolB]);

  assert.deepEqual(ranking, ["tool-a"]);
});

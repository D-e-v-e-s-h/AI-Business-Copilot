import assert from "node:assert/strict";
import test from "node:test";

import type { GeneratedTool } from "../src/modules/integrations/domain/entities/generated-tool.entity.js";
import type { Integration } from "../src/modules/integrations/domain/entities/integration.entity.js";
import type { IntegrationRepository } from "../src/modules/integrations/domain/repository/integration.repository.js";
import type { SwaggerFetcher } from "../src/modules/integrations/domain/repository/swagger-fetcher.js";
import type { ToolCacheRepository } from "../src/modules/integrations/domain/repository/tool-cache.repository.js";
import { extractOperations, parseOpenApiDocument } from "../src/modules/integrations/domain/services/openapi-document.service.js";
import { computeSwaggerHash } from "../src/modules/integrations/domain/services/swagger-hash.service.js";
import { buildTools } from "../src/modules/integrations/domain/services/tool-generator.service.js";
import { SwaggerSyncUseCase } from "../src/modules/integrations/usecase/swagger-sync.usecase.js";
import { SwaggerToolPipeline } from "../src/modules/integrations/usecase/swagger-tool-pipeline.js";
import { silenceConsoleError, silenceConsoleWarn } from "./helpers/console.js";
import { anIntegration } from "./helpers/fixtures.js";

const document = {
  openapi: "3.0.0",
  paths: {
    "/products/low-stock": {
      get: { operationId: "getLowStockProducts", summary: "Returns all products below minimum stock", parameters: [] }
    }
  }
};

const changedDocument = {
  openapi: "3.0.0",
  paths: {
    ...document.paths,
    "/orders": { get: { operationId: "listOrders", summary: "Returns all orders", parameters: [] } }
  }
};

/** The hash the pipeline will compute for `document`, as the sync would store it. */
const documentHash = computeSwaggerHash({ ...document, paths: document.paths });

type Repo = IntegrationRepository & { updates: Integration[] };

const fakeRepository = (existing: Integration | null): Repo => {
  const repository: Repo = {
    updates: [],
    create: async () => undefined,
    update: async (integration: Integration) => {
      repository.updates.push(integration);
    },
    findById: async (companyId: string) =>
      existing && existing.companyId === companyId ? existing : null,
    findByApplicationName: async () => null,
    listByCompany: async () => ({ items: [], total: 0 }),
    listSyncableAcrossCompanies: async () => []
  };

  return repository;
};

/** The tool set `document` generates, as a sync would have stored it. */
const toolsFor = (raw: unknown, applicationId = "app-1"): GeneratedTool[] =>
  buildTools(extractOperations(parseOpenApiDocument(raw)), applicationId);

type Cache = ToolCacheRepository & {
  stored: Array<{ applicationId: string; tools: GeneratedTool[] }>;
  reads: string[];
};

type FakeToolCacheOptions = {
  /**
   * What Redis already holds for the integration. `undefined` means the key is
   * absent — which is what an eviction, a flush or a Redis without persistence
   * leaves behind, and what Milestone 32 restores from.
   */
  initial?: GeneratedTool[];
  /** When set, `getTools` rejects with this message: Redis unreachable, not empty. */
  readError?: string;
};

/**
 * Milestone 32 repaired this fake. It previously answered `getTools` with a
 * flat `null` no matter what had been stored, which made it disagree with the
 * real `RedisToolCacheRepository` on the one distinction the recovery guard
 * turns on — and left every "unchanged Swagger" test asserting against a cache
 * that claimed to have lost its tools. It now behaves like the real one: what
 * `storeTools` wrote is what `getTools` returns, `[]` is a stored set rather
 * than an absent key, and an unwritten key reads as `null`.
 */
const fakeToolCache = (options: FakeToolCacheOptions = {}): Cache => {
  let current: GeneratedTool[] | null = options.initial ? [...options.initial] : null;

  const cache: Cache = {
    stored: [],
    reads: [],
    storeTools: async (applicationId: string, tools: readonly GeneratedTool[]) => {
      cache.stored.push({ applicationId, tools: [...tools] });
      current = [...tools];
    },
    getTools: async (integrationId: string) => {
      cache.reads.push(integrationId);

      if (options.readError !== undefined) {
        throw new Error(options.readError);
      }

      return current === null ? null : [...current];
    }
  };

  return cache;
};

const fetcherFor = (result: unknown): SwaggerFetcher => ({ fetch: async () => result });

const failingFetcher = (message: string): SwaggerFetcher => ({
  fetch: async () => {
    throw new Error(message);
  }
});

const useCaseFor = (repository: IntegrationRepository, fetcher: SwaggerFetcher, cache: ToolCacheRepository) =>
  new SwaggerSyncUseCase(repository, new SwaggerToolPipeline(fetcher, cache));

test("unchanged Swagger updates lastSyncedAt and regenerates nothing", async () => {
  const integration = anIntegration({ swaggerHash: documentHash, lastSyncedAt: "2026-08-01T00:00:00.000Z" });
  const repository = fakeRepository(integration);
  const cache = fakeToolCache({ initial: toolsFor(document) });

  const result = await useCaseFor(repository, fetcherFor(document), cache).execute("company-1", "app-1");

  assert.equal(result.status, "UNCHANGED");
  assert.equal(result.toolCount, null);

  // Frozen rule 12: tools are not regenerated merely because a sync ran.
  assert.deepEqual(cache.stored, []);

  assert.equal(repository.updates.length, 1);
  assert.equal(repository.updates[0]!.swaggerHash, documentHash);
  assert.notEqual(repository.updates[0]!.lastSyncedAt, integration.lastSyncedAt);
  assert.equal(repository.updates[0]!.status, "ACTIVE");
});

test("changed Swagger regenerates the tool set and stores the new hash", async () => {
  const integration = anIntegration({ swaggerHash: documentHash });
  const repository = fakeRepository(integration);
  const cache = fakeToolCache();

  const result = await useCaseFor(repository, fetcherFor(changedDocument), cache).execute("company-1", "app-1");

  assert.equal(result.status, "REGENERATED");
  assert.equal(result.toolCount, 2);

  assert.equal(cache.stored.length, 1);
  assert.equal(cache.stored[0]!.applicationId, "app-1");
  assert.equal(cache.stored[0]!.tools.length, 2);

  const updated = repository.updates[0]!;
  assert.notEqual(updated.swaggerHash, documentHash);
  assert.equal(updated.status, "ACTIVE");
  assert.equal(typeof updated.lastSyncedAt, "string");
});

test("regeneration preserves the toolId of an operation that still exists", async () => {
  const repository = fakeRepository(anIntegration({ swaggerHash: documentHash }));
  const cache = fakeToolCache();

  await useCaseFor(repository, fetcherFor(changedDocument), cache).execute("company-1", "app-1");

  const regenerated = cache.stored[0]!.tools;
  const lowStock = regenerated.find((tool) => tool.endpoint === "/products/low-stock");

  // The same endpoint under the same application must keep its identity, or a
  // report setting's sectionToolMapping would silently stop resolving.
  const cacheForFirstRun = fakeToolCache();
  await useCaseFor(fakeRepository(anIntegration({ swaggerHash: null })), fetcherFor(document), cacheForFirstRun).execute(
    "company-1",
    "app-1"
  );

  assert.equal(lowStock!.toolId, cacheForFirstRun.stored[0]!.tools[0]!.toolId);
});

test("a null swaggerHash is treated as an initial synchronization, not as unchanged", async () => {
  const integration = anIntegration({ swaggerHash: null, lastSyncedAt: null });
  const repository = fakeRepository(integration);
  const cache = fakeToolCache();

  const result = await useCaseFor(repository, fetcherFor(document), cache).execute("company-1", "app-1");

  assert.equal(result.status, "REGENERATED");
  assert.equal(result.toolCount, 1);
  assert.equal(cache.stored.length, 1);

  const updated = repository.updates[0]!;
  assert.equal(updated.swaggerHash, documentHash);
  assert.equal(updated.status, "ACTIVE");
  assert.equal(typeof updated.lastSyncedAt, "string");
});

test("a download failure marks the integration FAILED, leaves lastSyncedAt untouched, and rethrows", async () => {
  const integration = anIntegration({ swaggerHash: documentHash, lastSyncedAt: "2026-08-01T00:00:00.000Z" });
  const repository = fakeRepository(integration);
  const cache = fakeToolCache();

  await assert.rejects(
    () => useCaseFor(repository, failingFetcher("connect ECONNREFUSED"), cache).execute("company-1", "app-1"),
    (error: unknown) => {
      assert.match((error as Error).message, /Failed to download/);
      return true;
    }
  );

  assert.equal(repository.updates.length, 1);
  assert.equal(repository.updates[0]!.status, "FAILED");
  // lastSyncedAt records the last *successful* sync, so stale tools never look fresh.
  assert.equal(repository.updates[0]!.lastSyncedAt, integration.lastSyncedAt);
  assert.equal(repository.updates[0]!.swaggerHash, documentHash);
  assert.deepEqual(cache.stored, []);
});

test("an invalid OpenAPI document marks the integration FAILED and stores no tools", async () => {
  const repository = fakeRepository(anIntegration({ swaggerHash: documentHash }));
  const cache = fakeToolCache();

  await assert.rejects(() =>
    useCaseFor(repository, fetcherFor({ swagger: "2.0", paths: {} }), cache).execute("company-1", "app-1")
  );

  assert.equal(repository.updates[0]!.status, "FAILED");
  assert.deepEqual(cache.stored, []);
});

test("a successful sync restores a FAILED integration to ACTIVE", async () => {
  const repository = fakeRepository(anIntegration({ status: "FAILED", swaggerHash: documentHash }));
  const cache = fakeToolCache({ initial: toolsFor(document) });

  const result = await useCaseFor(repository, fetcherFor(document), cache).execute("company-1", "app-1");

  assert.equal(result.status, "UNCHANGED");
  assert.equal(repository.updates[0]!.status, "ACTIVE");
});

test("a FAILED integration whose Swagger also changed is regenerated and restored to ACTIVE", async () => {
  const repository = fakeRepository(anIntegration({ status: "FAILED", swaggerHash: documentHash }));
  const cache = fakeToolCache();

  const result = await useCaseFor(repository, fetcherFor(changedDocument), cache).execute("company-1", "app-1");

  assert.equal(result.status, "REGENERATED");
  assert.equal(repository.updates[0]!.status, "ACTIVE");
  assert.equal(cache.stored.length, 1);
});

test("an integration deactivated between the scan and the job is skipped without fetching", async () => {
  const repository = fakeRepository(anIntegration({ status: "INACTIVE" }));
  const cache = fakeToolCache();
  let fetched = false;
  const fetcher: SwaggerFetcher = {
    fetch: async () => {
      fetched = true;
      return document;
    }
  };

  const result = await useCaseFor(repository, fetcher, cache).execute("company-1", "app-1");

  assert.equal(result.status, "SKIPPED");
  assert.equal(fetched, false);
  assert.deepEqual(repository.updates, []);
  assert.deepEqual(cache.stored, []);
});

test("a PENDING integration is skipped without fetching", async () => {
  const repository = fakeRepository(anIntegration({ status: "PENDING", swaggerHash: null }));
  const cache = fakeToolCache();

  const result = await useCaseFor(repository, fetcherFor(document), cache).execute("company-1", "app-1");

  assert.equal(result.status, "SKIPPED");
  assert.deepEqual(cache.stored, []);
});

test("another company's integration is not found, and nothing is fetched or written", async () => {
  const repository = fakeRepository(anIntegration());
  const cache = fakeToolCache();
  let fetched = false;
  const fetcher: SwaggerFetcher = {
    fetch: async () => {
      fetched = true;
      return document;
    }
  };

  await assert.rejects(
    () => useCaseFor(repository, fetcher, cache).execute("company-2", "app-1"),
    (error: unknown) => {
      assert.equal((error as { statusCode?: number }).statusCode, 404);
      return true;
    }
  );

  assert.equal(fetched, false);
  assert.deepEqual(repository.updates, []);
  assert.deepEqual(cache.stored, []);
});

test("the Swagger document is downloaded exactly once per sync", async () => {
  let downloads = 0;
  const fetcher: SwaggerFetcher = {
    fetch: async () => {
      downloads += 1;
      return changedDocument;
    }
  };

  await useCaseFor(fakeRepository(anIntegration({ swaggerHash: documentHash })), fetcher, fakeToolCache()).execute(
    "company-1",
    "app-1"
  );

  assert.equal(downloads, 1);
});

test("a tool-storage failure marks the integration FAILED and does not advance the hash", async () => {
  const integration = anIntegration({ swaggerHash: documentHash, lastSyncedAt: "2026-08-01T00:00:00.000Z" });
  const repository = fakeRepository(integration);
  const cache: ToolCacheRepository = {
    storeTools: async () => {
      throw new Error("redis unavailable");
    },
    getTools: async () => null
  };

  await assert.rejects(() => useCaseFor(repository, fetcherFor(changedDocument), cache).execute("company-1", "app-1"));

  assert.equal(repository.updates.length, 1);
  assert.equal(repository.updates[0]!.status, "FAILED");
  assert.equal(repository.updates[0]!.swaggerHash, documentHash);
  assert.equal(repository.updates[0]!.lastSyncedAt, integration.lastSyncedAt);
});

test("the original failure is reported even when marking the integration FAILED also fails", async () => {
  const repository = fakeRepository(anIntegration({ swaggerHash: documentHash }));
  repository.update = async () => {
    throw new Error("firestore unavailable");
  };

  await assert.rejects(
    () => useCaseFor(repository, failingFetcher("connect ECONNREFUSED"), fakeToolCache()).execute("company-1", "app-1"),
    (error: unknown) => {
      assert.match((error as Error).message, /ECONNREFUSED/);
      return true;
    }
  );
});

/**
 * Milestone 32 — Tool Registry Durability & Recovery.
 *
 * The guard on the Hash Same branch. Everything below turns on the one
 * distinction `ToolCacheRepository.getTools()` already drew and nothing used:
 * `null` is an absent key, `[]` is a stored set that happens to be empty, and a
 * rejection is a Redis that could not be asked.
 */

test("M32: hash matches but the registry key is absent — the tool set is restored", async () => {
  const integration = anIntegration({ swaggerHash: documentHash, lastSyncedAt: "2026-08-01T00:00:00.000Z" });
  const repository = fakeRepository(integration);
  // No `initial`: the key is gone, as an eviction or a flush would leave it.
  const cache = fakeToolCache();

  const restoreWarnings: unknown[][] = [];
  const restore = silenceConsoleWarn((...args: unknown[]) => restoreWarnings.push(args));

  let result;

  try {
    result = await useCaseFor(repository, fetcherFor(document), cache).execute("company-1", "app-1");
  } finally {
    restore();
  }

  assert.equal(result.status, "RESTORED");
  assert.equal(result.toolCount, 1);

  // Regenerated through the ordinary pipeline, into the ordinary key.
  assert.equal(cache.stored.length, 1);
  assert.equal(cache.stored[0]!.applicationId, "app-1");
  assert.deepEqual(cache.stored[0]!.tools, toolsFor(document));

  const updated = repository.updates[0]!;
  assert.equal(updated.status, "ACTIVE");
  assert.equal(updated.swaggerHash, documentHash, "the hash is unchanged — only the cache was lost");
  assert.notEqual(updated.lastSyncedAt, integration.lastSyncedAt);

  // One operational warning, identifiers and a count only.
  assert.equal(restoreWarnings.length, 1);

  const line = JSON.parse(String(restoreWarnings[0]![0])) as Record<string, unknown>;

  assert.equal(line.severity, "warn");
  assert.equal(line.companyId, "company-1");
  assert.equal(line.integrationId, "app-1");
  assert.equal(line.toolCount, 1);
  assert.equal(JSON.stringify(line).includes(integration.swaggerUrl), false);
});

test("M32: hash matches and the registry key is present — UNCHANGED, nothing regenerated", async () => {
  const repository = fakeRepository(anIntegration({ swaggerHash: documentHash }));
  const cache = fakeToolCache({ initial: toolsFor(document) });

  const result = await useCaseFor(repository, fetcherFor(document), cache).execute("company-1", "app-1");

  assert.equal(result.status, "UNCHANGED");
  assert.equal(result.toolCount, null);
  assert.deepEqual(cache.stored, []);
  assert.deepEqual(cache.reads, ["app-1"], "the registry is consulted exactly once");
});

test("M32: hash matches and the stored set is legitimately empty — UNCHANGED, not a regeneration loop", async () => {
  // A valid OpenAPI 3.x document with no operations generates zero tools; the
  // key exists and holds `[]`. Reading that as loss would re-download and
  // regenerate this integration on every cycle, for ever.
  const emptyDocument = { openapi: "3.0.0", paths: {} };
  const emptyHash = computeSwaggerHash(parseOpenApiDocument(emptyDocument));
  const repository = fakeRepository(anIntegration({ swaggerHash: emptyHash }));
  const cache = fakeToolCache({ initial: [] });

  const result = await useCaseFor(repository, fetcherFor(emptyDocument), cache).execute("company-1", "app-1");

  assert.equal(result.status, "UNCHANGED");
  assert.deepEqual(cache.stored, [], "an empty stored set is a set, not a missing one");
});

test("M32: a Redis lookup failure is UNKNOWN — UNCHANGED, never FAILED, never announced", async () => {
  const integration = anIntegration({ swaggerHash: documentHash, lastSyncedAt: "2026-08-01T00:00:00.000Z" });
  const repository = fakeRepository(integration);
  const cache = fakeToolCache({ readError: "READONLY You can't write against a read only replica." });
  const notices: unknown[] = [];

  const errors: unknown[][] = [];
  const restore = silenceConsoleError((...args: unknown[]) => errors.push(args));

  let result;

  try {
    result = await new SwaggerSyncUseCase(
      repository,
      new SwaggerToolPipeline(fetcherFor(document), cache),
      undefined,
      { notifySystem: async () => notices.push("notified") }
    ).execute("company-1", "app-1");
  } finally {
    restore();
  }

  // Regenerating into an unreachable Redis would fail, and failing would mark
  // the integration FAILED and announce it to every admin of the company.
  assert.equal(result.status, "UNCHANGED");
  assert.deepEqual(cache.stored, []);
  assert.equal(repository.updates.length, 1);
  assert.equal(repository.updates[0]!.status, "ACTIVE");
  assert.notEqual(repository.updates[0]!.lastSyncedAt, integration.lastSyncedAt);
  assert.deepEqual(notices, []);

  // Exactly one operational log, and it carries no URL, credential or document.
  assert.equal(errors.length, 1);

  const line = JSON.parse(String(errors[0]![0])) as Record<string, unknown>;

  assert.equal(line.severity, "error");
  assert.equal(line.applicationId, "app-1");
  assert.equal(line.errorMessage, "READONLY You can't write against a read only replica.");
  assert.equal(JSON.stringify(line).includes(integration.swaggerUrl), false);
});

test("M32: a changed Swagger regenerates once on its own evidence and never consults the registry", async () => {
  const repository = fakeRepository(anIntegration({ swaggerHash: documentHash }));
  const cache = fakeToolCache();

  const result = await useCaseFor(repository, fetcherFor(changedDocument), cache).execute("company-1", "app-1");

  assert.equal(result.status, "REGENERATED", "a real Swagger change is never reported as a recovery");
  assert.equal(result.toolCount, 2);
  assert.equal(cache.stored.length, 1, "exactly one regeneration, not one per branch");
  assert.deepEqual(cache.reads, [], "the hash already decided; a Redis round trip would be waste");
});

test("M32: PENDING and INACTIVE integrations are skipped before any registry lookup or fetch", async () => {
  for (const status of ["PENDING", "INACTIVE"] as const) {
    const repository = fakeRepository(anIntegration({ status, swaggerHash: documentHash }));
    const cache = fakeToolCache();
    let fetched = false;
    const fetcher: SwaggerFetcher = {
      fetch: async () => {
        fetched = true;
        return document;
      }
    };

    const result = await useCaseFor(repository, fetcher, cache).execute("company-1", "app-1");

    assert.equal(result.status, "SKIPPED");
    assert.equal(fetched, false);
    assert.deepEqual(cache.reads, [], `a ${status} integration is never checked for a lost registry`);
    assert.deepEqual(cache.stored, []);
    assert.deepEqual(repository.updates, []);
  }
});

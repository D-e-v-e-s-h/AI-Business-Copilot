import assert from "node:assert/strict";
import test from "node:test";

import type { GeneratedTool } from "../src/modules/integrations/domain/entities/generated-tool.entity.js";
import type { Integration } from "../src/modules/integrations/domain/entities/integration.entity.js";
import type { IntegrationRepository } from "../src/modules/integrations/domain/repository/integration.repository.js";
import type { SwaggerFetcher } from "../src/modules/integrations/domain/repository/swagger-fetcher.js";
import type { ToolCacheRepository } from "../src/modules/integrations/domain/repository/tool-cache.repository.js";
import { computeSwaggerHash } from "../src/modules/integrations/domain/services/swagger-hash.service.js";
import { SwaggerSyncUseCase } from "../src/modules/integrations/usecase/swagger-sync.usecase.js";
import { SwaggerToolPipeline } from "../src/modules/integrations/usecase/swagger-tool-pipeline.js";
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

type Cache = ToolCacheRepository & { stored: Array<{ applicationId: string; tools: GeneratedTool[] }> };

const fakeToolCache = (): Cache => {
  const cache: Cache = {
    stored: [],
    storeTools: async (applicationId: string, tools: readonly GeneratedTool[]) => {
      cache.stored.push({ applicationId, tools: [...tools] });
    },
    getTools: async () => null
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
  const cache = fakeToolCache();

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
  const cache = fakeToolCache();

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

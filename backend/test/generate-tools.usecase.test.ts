import assert from "node:assert/strict";
import test from "node:test";

import type { GeneratedTool } from "../src/modules/integrations/domain/entities/generated-tool.entity.js";
import type { Integration } from "../src/modules/integrations/domain/entities/integration.entity.js";
import type { IntegrationRepository } from "../src/modules/integrations/domain/repository/integration.repository.js";
import type { SwaggerFetcher } from "../src/modules/integrations/domain/repository/swagger-fetcher.js";
import type { ToolCacheRepository } from "../src/modules/integrations/domain/repository/tool-cache.repository.js";
import { GenerateToolsUseCase } from "../src/modules/integrations/usecase/generate-tools.usecase.js";

const sample: Integration = {
  integrationId: "int-1",
  companyId: "company-1",
  applicationName: "Inventory ERP",
  applicationType: "INVENTORY",
  baseApiUrl: "https://inventory.company.com/api",
  swaggerUrl: "https://inventory.company.com/swagger.json",
  authenticationType: "NONE",
  credentials: null,
  injectSettings: false,
  settingsPath: null,
  swaggerHash: null,
  status: "PENDING",
  lastSyncedAt: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z"
};

const validDocument = {
  openapi: "3.0.0",
  paths: {
    "/products/low-stock": {
      get: { operationId: "getLowStockProducts", summary: "Returns all products below minimum stock", parameters: [] }
    }
  }
};

const fakeIntegrationRepository = (
  existing: Integration | null
): IntegrationRepository & { updated: Integration[] } => {
  const repository = {
    updated: [] as Integration[],
    create: async () => undefined,
    update: async (integration: Integration) => {
      repository.updated.push(integration);
    },
    findById: async () => existing,
    findByApplicationName: async () => null,
    listByCompany: async () => ({ items: [], total: 0 }),
    listSyncableAcrossCompanies: async () => []
  };

  return repository;
};

const fakeFetcher = (result: unknown | (() => Promise<unknown>)): SwaggerFetcher => ({
  fetch: async () => (typeof result === "function" ? (result as () => Promise<unknown>)() : result)
});

const failingFetcher = (message: string): SwaggerFetcher => ({
  fetch: async () => {
    throw new Error(message);
  }
});

const fakeToolCache = (): ToolCacheRepository & { stored: Array<{ integrationId: string; tools: GeneratedTool[] }> } => {
  const repository = {
    stored: [] as Array<{ integrationId: string; tools: GeneratedTool[] }>,
    storeTools: async (integrationId: string, tools: readonly GeneratedTool[]) => {
      repository.stored.push({ integrationId, tools: [...tools] });
    },
    getTools: async () => null
  };

  return repository;
};

test("downloads, validates, generates tools, caches them, and activates the integration", async () => {
  const integrationRepository = fakeIntegrationRepository(sample);
  const toolCache = fakeToolCache();
  const useCase = new GenerateToolsUseCase(integrationRepository, fakeFetcher(validDocument), toolCache);

  const result = await useCase.execute("company-1", "int-1", "user-1");

  assert.equal(result.tools.length, 1);
  assert.equal(result.tools[0]!.toolName, "getLowStockProducts");
  assert.equal(result.tools[0]!.applicationId, "int-1");

  assert.equal(result.integration.status, "ACTIVE");
  assert.equal(typeof result.integration.swaggerHash, "string");
  assert.ok(result.integration.swaggerHash!.length > 0);
  assert.equal(typeof result.integration.lastSyncedAt, "string");
  assert.notEqual(result.integration.updatedAt, sample.updatedAt);

  assert.deepEqual(integrationRepository.updated, [result.integration]);
  assert.deepEqual(toolCache.stored, [{ integrationId: "int-1", tools: result.tools }]);
});

test("throws 404 NOT_FOUND when the integration does not exist, without downloading or storing anything", async () => {
  const integrationRepository = fakeIntegrationRepository(null);
  const toolCache = fakeToolCache();
  let fetchCalled = false;
  const fetcher: SwaggerFetcher = {
    fetch: async () => {
      fetchCalled = true;
      return validDocument;
    }
  };
  const useCase = new GenerateToolsUseCase(integrationRepository, fetcher, toolCache);

  await assert.rejects(
    () => useCase.execute("company-1", "missing", "user-1"),
    (error: unknown) => {
      assert.equal((error as { statusCode?: number }).statusCode, 404);
      return true;
    }
  );
  assert.equal(fetchCalled, false);
  assert.deepEqual(toolCache.stored, []);
});

test("throws 400 VALIDATION_ERROR when the Swagger document cannot be downloaded", async () => {
  const integrationRepository = fakeIntegrationRepository(sample);
  const toolCache = fakeToolCache();
  const useCase = new GenerateToolsUseCase(
    integrationRepository,
    failingFetcher("connect ECONNREFUSED"),
    toolCache
  );

  await assert.rejects(
    () => useCase.execute("company-1", "int-1", "user-1"),
    (error: unknown) => {
      assert.equal((error as { statusCode?: number }).statusCode, 400);
      assert.equal((error as { code?: string }).code, "VALIDATION_ERROR");
      assert.match((error as Error).message, /Failed to download/);
      assert.match((error as Error).message, /ECONNREFUSED/);
      return true;
    }
  );
  assert.deepEqual(integrationRepository.updated, []);
  assert.deepEqual(toolCache.stored, []);
});

test("throws 400 VALIDATION_ERROR when the downloaded document is not a supported OpenAPI document", async () => {
  const integrationRepository = fakeIntegrationRepository(sample);
  const toolCache = fakeToolCache();
  const useCase = new GenerateToolsUseCase(
    integrationRepository,
    fakeFetcher({ swagger: "2.0", paths: {} }),
    toolCache
  );

  await assert.rejects(
    () => useCase.execute("company-1", "int-1", "user-1"),
    (error: unknown) => {
      assert.equal((error as { statusCode?: number }).statusCode, 400);
      assert.equal((error as { code?: string }).code, "VALIDATION_ERROR");
      return true;
    }
  );
  assert.deepEqual(integrationRepository.updated, []);
  assert.deepEqual(toolCache.stored, []);
});

test("generates zero tools (but still succeeds) for a valid document with no paths", async () => {
  const integrationRepository = fakeIntegrationRepository(sample);
  const toolCache = fakeToolCache();
  const useCase = new GenerateToolsUseCase(
    integrationRepository,
    fakeFetcher({ openapi: "3.0.0", paths: {} }),
    toolCache
  );

  const result = await useCase.execute("company-1", "int-1", "user-1");

  assert.deepEqual(result.tools, []);
  assert.equal(result.integration.status, "ACTIVE");
  assert.deepEqual(toolCache.stored, [{ integrationId: "int-1", tools: [] }]);
});

test("produces the same swaggerHash across two runs when the document is unchanged", async () => {
  const integrationRepository = fakeIntegrationRepository(sample);
  const toolCache = fakeToolCache();
  const useCase = new GenerateToolsUseCase(integrationRepository, fakeFetcher(validDocument), toolCache);

  const first = await useCase.execute("company-1", "int-1", "user-1");

  integrationRepository.findById = async () => first.integration;
  const second = await useCase.execute("company-1", "int-1", "user-1");

  assert.equal(first.integration.swaggerHash, second.integration.swaggerHash);
});

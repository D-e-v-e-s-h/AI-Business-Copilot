import assert from "node:assert/strict";
import test from "node:test";

import type { Integration } from "../src/modules/integrations/domain/entities/integration.entity.js";
import type { IntegrationRepository } from "../src/modules/integrations/domain/repository/integration.repository.js";
import { CreateIntegrationUseCase } from "../src/modules/integrations/usecase/create-integration.usecase.js";

const fakeRepository = (options: { existing?: Integration | null } = {}): IntegrationRepository & { created: Integration[] } => {
  const repository = {
    created: [] as Integration[],
    create: async (integration: Integration) => {
      repository.created.push(integration);
    },
    update: async () => {
      throw new Error("not used in this test");
    },
    findById: async () => null,
    findByApplicationName: async () => options.existing ?? null,
    listByCompany: async () => ({ items: [], total: 0 }),
    listSyncableAcrossCompanies: async () => []
  };

  return repository;
};

const baseInput = {
  companyId: "company-1",
  userId: "user-1",
  applicationName: "Inventory ERP",
  applicationType: "INVENTORY" as const,
  baseApiUrl: "https://inventory.company.com/api",
  swaggerUrl: "https://inventory.company.com/swagger.json",
  authenticationType: "NONE" as const,
  credentials: null,
  injectSettings: false,
  settingsPath: null
};

test("creates an integration with status PENDING and a generated id", async () => {
  const repository = fakeRepository();
  const useCase = new CreateIntegrationUseCase(repository);

  const integration = await useCase.execute(baseInput);

  assert.equal(integration.status, "PENDING");
  assert.equal(integration.companyId, "company-1");
  assert.equal(typeof integration.integrationId, "string");
  assert.ok(integration.integrationId.length > 0);
  assert.equal(integration.swaggerHash, null);
  assert.equal(integration.lastSyncedAt, null);
  assert.deepEqual(repository.created, [integration]);
});

test("rejects creating a duplicate applicationName for the same company with 409 CONFLICT", async () => {
  const existing: Integration = {
    integrationId: "existing-id",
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
    status: "ACTIVE",
    lastSyncedAt: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z"
  };
  const repository = fakeRepository({ existing });
  const useCase = new CreateIntegrationUseCase(repository);

  await assert.rejects(
    () => useCase.execute(baseInput),
    (error: unknown) => {
      assert.ok(error instanceof Error);
      assert.equal((error as { statusCode?: number }).statusCode, 409);
      assert.equal((error as { code?: string }).code, "CONFLICT");
      return true;
    }
  );
  assert.deepEqual(repository.created, []);
});

import assert from "node:assert/strict";
import test from "node:test";

import type { Integration } from "../src/modules/integrations/domain/entities/integration.entity.js";
import type { IntegrationRepository } from "../src/modules/integrations/domain/repository/integration.repository.js";
import { ActivateIntegrationUseCase } from "../src/modules/integrations/usecase/activate-integration.usecase.js";
import { DeactivateIntegrationUseCase } from "../src/modules/integrations/usecase/deactivate-integration.usecase.js";

const baseIntegration: Integration = {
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

const fakeRepository = (existing: Integration | null): IntegrationRepository & { updated: Integration[] } => {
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

test("ActivateIntegrationUseCase sets status to ACTIVE", async () => {
  const repository = fakeRepository(baseIntegration);
  const useCase = new ActivateIntegrationUseCase(repository);

  const result = await useCase.execute("company-1", "int-1", "user-1");

  assert.equal(result.status, "ACTIVE");
  assert.deepEqual(repository.updated, [result]);
});

test("ActivateIntegrationUseCase throws 404 NOT_FOUND when the integration does not exist", async () => {
  const useCase = new ActivateIntegrationUseCase(fakeRepository(null));

  await assert.rejects(
    () => useCase.execute("company-1", "missing", "user-1"),
    (error: unknown) => {
      assert.equal((error as { statusCode?: number }).statusCode, 404);
      return true;
    }
  );
});

test("DeactivateIntegrationUseCase sets status to INACTIVE", async () => {
  const repository = fakeRepository({ ...baseIntegration, status: "ACTIVE" });
  const useCase = new DeactivateIntegrationUseCase(repository);

  const result = await useCase.execute("company-1", "int-1", "user-1");

  assert.equal(result.status, "INACTIVE");
  assert.deepEqual(repository.updated, [result]);
});

test("DeactivateIntegrationUseCase throws 404 NOT_FOUND when the integration does not exist", async () => {
  const useCase = new DeactivateIntegrationUseCase(fakeRepository(null));

  await assert.rejects(
    () => useCase.execute("company-1", "missing", "user-1"),
    (error: unknown) => {
      assert.equal((error as { statusCode?: number }).statusCode, 404);
      return true;
    }
  );
});

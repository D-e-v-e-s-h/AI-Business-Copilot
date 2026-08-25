import assert from "node:assert/strict";
import test from "node:test";

import type { Integration } from "../src/modules/integrations/domain/entities/integration.entity.js";
import type { IntegrationRepository } from "../src/modules/integrations/domain/repository/integration.repository.js";
import { UpdateIntegrationUseCase } from "../src/modules/integrations/usecase/update-integration.usecase.js";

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
  swaggerHash: "abc123",
  status: "ACTIVE",
  lastSyncedAt: "2026-01-02T00:00:00.000Z",
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z"
};

const fakeRepository = (options: {
  existing?: Integration | null;
  duplicate?: Integration | null;
}): IntegrationRepository & { updated: Integration[] } => {
  const repository = {
    updated: [] as Integration[],
    create: async () => undefined,
    update: async (integration: Integration) => {
      repository.updated.push(integration);
    },
    findById: async () => options.existing ?? null,
    findByApplicationName: async () => options.duplicate ?? null,
    listByCompany: async () => ({ items: [], total: 0 }),
    listSyncableAcrossCompanies: async () => []
  };

  return repository;
};

test("merges a partial update onto the existing integration and bumps updatedAt", async () => {
  const repository = fakeRepository({ existing: baseIntegration });
  const useCase = new UpdateIntegrationUseCase(repository);

  const result = await useCase.execute({
    companyId: "company-1",
    userId: "user-1",
    integrationId: "int-1",
    applicationName: "Inventory ERP v2"
  });

  assert.equal(result.applicationName, "Inventory ERP v2");
  assert.equal(result.baseApiUrl, baseIntegration.baseApiUrl);
  assert.equal(result.swaggerHash, "abc123");
  assert.notEqual(result.updatedAt, baseIntegration.updatedAt);
  assert.deepEqual(repository.updated, [result]);
});

test("throws 404 NOT_FOUND when the integration does not exist", async () => {
  const repository = fakeRepository({ existing: null });
  const useCase = new UpdateIntegrationUseCase(repository);

  await assert.rejects(
    () => useCase.execute({ companyId: "company-1", userId: "user-1", integrationId: "missing", applicationName: "New Name" }),
    (error: unknown) => {
      assert.equal((error as { statusCode?: number }).statusCode, 404);
      return true;
    }
  );
});

test("throws 409 CONFLICT when renaming to an applicationName already used by another integration", async () => {
  const duplicate: Integration = { ...baseIntegration, integrationId: "int-2", applicationName: "Taken Name" };
  const repository = fakeRepository({ existing: baseIntegration, duplicate });
  const useCase = new UpdateIntegrationUseCase(repository);

  await assert.rejects(
    () => useCase.execute({ companyId: "company-1", userId: "user-1", integrationId: "int-1", applicationName: "Taken Name" }),
    (error: unknown) => {
      assert.equal((error as { statusCode?: number }).statusCode, 409);
      return true;
    }
  );
});

test("throws 400 VALIDATION_ERROR when the merged result has injectSettings true without a settingsPath", async () => {
  const repository = fakeRepository({ existing: baseIntegration });
  const useCase = new UpdateIntegrationUseCase(repository);

  await assert.rejects(
    () => useCase.execute({ companyId: "company-1", userId: "user-1", integrationId: "int-1", injectSettings: true }),
    (error: unknown) => {
      assert.equal((error as { statusCode?: number }).statusCode, 400);
      assert.equal((error as { code?: string }).code, "VALIDATION_ERROR");
      return true;
    }
  );
});

test("clears credentials to null when authenticationType is switched to NONE", async () => {
  const withCredentials: Integration = {
    ...baseIntegration,
    authenticationType: "BEARER",
    credentials: { bearerToken: "secret" }
  };
  const repository = fakeRepository({ existing: withCredentials });
  const useCase = new UpdateIntegrationUseCase(repository);

  const result = await useCase.execute({ companyId: "company-1", userId: "user-1", integrationId: "int-1", authenticationType: "NONE" });

  assert.equal(result.authenticationType, "NONE");
  assert.equal(result.credentials, null);
});

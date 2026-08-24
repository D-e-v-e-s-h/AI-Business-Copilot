import assert from "node:assert/strict";
import test from "node:test";

import type { Integration } from "../src/modules/integrations/domain/entities/integration.entity.js";
import type { IntegrationRepository } from "../src/modules/integrations/domain/repository/integration.repository.js";
import { GetIntegrationUseCase } from "../src/modules/integrations/usecase/get-integration.usecase.js";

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
  status: "ACTIVE",
  lastSyncedAt: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z"
};

const fakeRepository = (found: Integration | null): IntegrationRepository => ({
  create: async () => undefined,
  update: async () => undefined,
  findById: async (companyId, integrationId) =>
    found && found.companyId === companyId && found.integrationId === integrationId ? found : null,
  findByApplicationName: async () => null,
  listByCompany: async () => ({ items: [], total: 0 }),
  listSyncableAcrossCompanies: async () => []
});

test("returns the integration when it exists for the requesting company", async () => {
  const useCase = new GetIntegrationUseCase(fakeRepository(sample));

  const result = await useCase.execute("company-1", "int-1");

  assert.deepEqual(result, sample);
});

test("throws 404 NOT_FOUND when the integration does not exist", async () => {
  const useCase = new GetIntegrationUseCase(fakeRepository(null));

  await assert.rejects(
    () => useCase.execute("company-1", "missing-id"),
    (error: unknown) => {
      assert.equal((error as { statusCode?: number }).statusCode, 404);
      assert.equal((error as { code?: string }).code, "NOT_FOUND");
      return true;
    }
  );
});

test("throws 404 NOT_FOUND when the integration belongs to a different company (tenant isolation)", async () => {
  const useCase = new GetIntegrationUseCase(fakeRepository(sample));

  await assert.rejects(
    () => useCase.execute("company-2", "int-1"),
    (error: unknown) => {
      assert.equal((error as { statusCode?: number }).statusCode, 404);
      return true;
    }
  );
});

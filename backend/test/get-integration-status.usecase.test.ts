import assert from "node:assert/strict";
import test from "node:test";

import type { Integration } from "../src/modules/integrations/domain/entities/integration.entity.js";
import type { IntegrationRepository } from "../src/modules/integrations/domain/repository/integration.repository.js";
import { GetIntegrationStatusUseCase } from "../src/modules/integrations/usecase/get-integration-status.usecase.js";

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
  swaggerHash: "abc123",
  status: "ACTIVE",
  lastSyncedAt: "2026-01-02T00:00:00.000Z",
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z"
};

const fakeRepository = (found: Integration | null): IntegrationRepository => ({
  create: async () => undefined,
  update: async () => undefined,
  findById: async () => found,
  findByApplicationName: async () => null,
  listByCompany: async () => ({ items: [], total: 0 }),
  listSyncableAcrossCompanies: async () => []
});

test("returns only status-relevant fields, never internal fields like swaggerHash", async () => {
  const useCase = new GetIntegrationStatusUseCase(fakeRepository(sample));

  const result = await useCase.execute("company-1", "int-1");

  assert.deepEqual(result, { integrationId: "int-1", status: "ACTIVE", lastSyncedAt: "2026-01-02T00:00:00.000Z" });
  assert.ok(!("swaggerHash" in result));
});

test("throws 404 NOT_FOUND when the integration does not exist", async () => {
  const useCase = new GetIntegrationStatusUseCase(fakeRepository(null));

  await assert.rejects(
    () => useCase.execute("company-1", "missing"),
    (error: unknown) => {
      assert.equal((error as { statusCode?: number }).statusCode, 404);
      return true;
    }
  );
});

import assert from "node:assert/strict";
import test from "node:test";

import type { Integration } from "../src/modules/integrations/domain/entities/integration.entity.js";
import type { ConnectionTester, ConnectionTestResult, ConnectionTestTarget } from "../src/modules/integrations/domain/repository/connection-tester.js";
import type { IntegrationRepository } from "../src/modules/integrations/domain/repository/integration.repository.js";
import { TestConnectionUseCase } from "../src/modules/integrations/usecase/test-connection.usecase.js";

const sample: Integration = {
  integrationId: "int-1",
  companyId: "company-1",
  applicationName: "Inventory ERP",
  applicationType: "INVENTORY",
  baseApiUrl: "https://inventory.company.com/api",
  swaggerUrl: "https://inventory.company.com/swagger.json",
  authenticationType: "BEARER",
  credentials: { bearerToken: "secret-token" },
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
  findById: async () => found,
  findByApplicationName: async () => null,
  listByCompany: async () => ({ items: [], total: 0 }),
  listSyncableAcrossCompanies: async () => []
});

const fakeTester = (result: ConnectionTestResult, calls: ConnectionTestTarget[]): ConnectionTester => ({
  test: async (target) => {
    calls.push(target);
    return result;
  }
});

test("passes the integration's baseApiUrl, authenticationType, and credentials to the connection tester", async () => {
  const calls: ConnectionTestTarget[] = [];
  const useCase = new TestConnectionUseCase(
    fakeRepository(sample),
    fakeTester({ success: true, statusCode: 200, message: "ok" }, calls)
  );

  const result = await useCase.execute("company-1", "int-1");

  assert.deepEqual(result, { success: true, statusCode: 200, message: "ok" });
  assert.deepEqual(calls, [
    { baseApiUrl: sample.baseApiUrl, authenticationType: "BEARER", credentials: { bearerToken: "secret-token" } }
  ]);
});

test("throws 404 NOT_FOUND when the integration does not exist, without calling the connection tester", async () => {
  const calls: ConnectionTestTarget[] = [];
  const useCase = new TestConnectionUseCase(fakeRepository(null), fakeTester({ success: true, message: "ok" }, calls));

  await assert.rejects(
    () => useCase.execute("company-1", "missing"),
    (error: unknown) => {
      assert.equal((error as { statusCode?: number }).statusCode, 404);
      return true;
    }
  );
  assert.deepEqual(calls, []);
});

test("surfaces a failed connection test result without throwing", async () => {
  const calls: ConnectionTestTarget[] = [];
  const useCase = new TestConnectionUseCase(
    fakeRepository(sample),
    fakeTester({ success: false, statusCode: 401, message: "rejected" }, calls)
  );

  const result = await useCase.execute("company-1", "int-1");

  assert.deepEqual(result, { success: false, statusCode: 401, message: "rejected" });
});

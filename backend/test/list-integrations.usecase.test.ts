import assert from "node:assert/strict";
import test from "node:test";

import type { IntegrationRepository, ListIntegrationsFilter } from "../src/modules/integrations/domain/repository/integration.repository.js";
import { ListIntegrationsUseCase } from "../src/modules/integrations/usecase/list-integrations.usecase.js";

const fakeRepository = (total: number, capturedFilters: ListIntegrationsFilter[]): IntegrationRepository => ({
  create: async () => undefined,
  update: async () => undefined,
  findById: async () => null,
  findByApplicationName: async () => null,
  listByCompany: async (_companyId, filter) => {
    capturedFilters.push(filter);
    return { items: [], total };
  },
  listSyncableAcrossCompanies: async () => []
});

test("computes pagination metadata from the repository's total count", async () => {
  const filters: ListIntegrationsFilter[] = [];
  const useCase = new ListIntegrationsUseCase(fakeRepository(45, filters));

  const result = await useCase.execute({ companyId: "company-1", page: 2, limit: 20 });

  assert.equal(result.total, 45);
  assert.equal(result.page, 2);
  assert.equal(result.limit, 20);
  assert.equal(result.totalPages, 3);
  assert.deepEqual(filters, [{ page: 2, limit: 20, status: undefined }]);
});

test("returns zero total pages when there are no integrations", async () => {
  const filters: ListIntegrationsFilter[] = [];
  const useCase = new ListIntegrationsUseCase(fakeRepository(0, filters));

  const result = await useCase.execute({ companyId: "company-1", page: 1, limit: 20 });

  assert.equal(result.total, 0);
  assert.equal(result.totalPages, 0);
});

test("passes an optional status filter through to the repository", async () => {
  const filters: ListIntegrationsFilter[] = [];
  const useCase = new ListIntegrationsUseCase(fakeRepository(0, filters));

  await useCase.execute({ companyId: "company-1", page: 1, limit: 20, status: "ACTIVE" });

  assert.deepEqual(filters, [{ page: 1, limit: 20, status: "ACTIVE" }]);
});

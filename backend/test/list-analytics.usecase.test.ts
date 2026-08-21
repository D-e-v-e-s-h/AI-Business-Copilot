import assert from "node:assert/strict";
import test from "node:test";

import type { AnalyticsRepository, ListAnalyticsFilter } from "../src/modules/analytics/domain/repository/analytics.repository.js";
import { ListAnalyticsUseCase } from "../src/modules/analytics/usecase/list-analytics.usecase.js";

const fakeRepository = (total: number, capturedFilters: ListAnalyticsFilter[]): AnalyticsRepository => ({
  findById: async () => null,
  listByApplication: async () => [],
  listByCompany: async (_companyId, filter) => {
    capturedFilters.push(filter);
    return { items: [], total };
  }
});

test("computes pagination metadata from the repository's total count", async () => {
  const filters: ListAnalyticsFilter[] = [];
  const useCase = new ListAnalyticsUseCase(fakeRepository(45, filters));

  const result = await useCase.execute({ companyId: "company-1", page: 2, limit: 20 });

  assert.equal(result.total, 45);
  assert.equal(result.page, 2);
  assert.equal(result.limit, 20);
  assert.equal(result.totalPages, 3);
  assert.deepEqual(filters, [{ page: 2, limit: 20 }]);
});

test("returns zero total pages when there are no analytics records", async () => {
  const filters: ListAnalyticsFilter[] = [];
  const useCase = new ListAnalyticsUseCase(fakeRepository(0, filters));

  const result = await useCase.execute({ companyId: "company-1", page: 1, limit: 20 });

  assert.equal(result.total, 0);
  assert.equal(result.totalPages, 0);
});

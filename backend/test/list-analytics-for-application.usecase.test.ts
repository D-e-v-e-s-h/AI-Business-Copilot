import assert from "node:assert/strict";
import test from "node:test";

import type {
  AnalyticsRepository,
  ListAnalyticsForApplicationFilter
} from "../src/modules/analytics/domain/repository/analytics.repository.js";
import { ListAnalyticsForApplicationUseCase } from "../src/modules/analytics/usecase/list-analytics-for-application.usecase.js";

const fakeRepository = (
  capturedCalls: Array<{ companyId: string; applicationId: string; filter: ListAnalyticsForApplicationFilter }>
): AnalyticsRepository => ({
  findById: async () => null,
  listByCompany: async () => ({ items: [], total: 0 }),
  listByApplication: async (companyId, applicationId, filter) => {
    capturedCalls.push({ companyId, applicationId, filter });
    return [];
  }
});

test("delegates to the repository scoped by company and application", async () => {
  const calls: Array<{ companyId: string; applicationId: string; filter: ListAnalyticsForApplicationFilter }> = [];
  const useCase = new ListAnalyticsForApplicationUseCase(fakeRepository(calls));

  await useCase.execute({ companyId: "company-1", applicationId: "app-1", from: "2026-08-01", to: "2026-08-10", limit: 20 });

  assert.deepEqual(calls, [
    { companyId: "company-1", applicationId: "app-1", filter: { from: "2026-08-01", to: "2026-08-10", limit: 20 } }
  ]);
});

test("works with no date range supplied", async () => {
  const calls: Array<{ companyId: string; applicationId: string; filter: ListAnalyticsForApplicationFilter }> = [];
  const useCase = new ListAnalyticsForApplicationUseCase(fakeRepository(calls));

  await useCase.execute({ companyId: "company-1", applicationId: "app-1", limit: 20 });

  assert.deepEqual(calls, [
    { companyId: "company-1", applicationId: "app-1", filter: { from: undefined, to: undefined, limit: 20 } }
  ]);
});

test("throws 400 VALIDATION_ERROR when 'from' is after 'to'", async () => {
  const calls: Array<{ companyId: string; applicationId: string; filter: ListAnalyticsForApplicationFilter }> = [];
  const useCase = new ListAnalyticsForApplicationUseCase(fakeRepository(calls));

  await assert.rejects(
    () => useCase.execute({ companyId: "company-1", applicationId: "app-1", from: "2026-08-10", to: "2026-08-01", limit: 20 }),
    (error: unknown) => {
      assert.equal((error as { statusCode?: number }).statusCode, 400);
      assert.equal((error as { code?: string }).code, "VALIDATION_ERROR");
      return true;
    }
  );
  assert.equal(calls.length, 0);
});

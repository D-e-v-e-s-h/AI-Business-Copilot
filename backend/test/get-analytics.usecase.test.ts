import assert from "node:assert/strict";
import test from "node:test";

import type { Analytics } from "../src/modules/analytics/domain/entities/analytics.entity.js";
import type { AnalyticsRepository } from "../src/modules/analytics/domain/repository/analytics.repository.js";
import { GetAnalyticsUseCase } from "../src/modules/analytics/usecase/get-analytics.usecase.js";

const sample: Analytics = {
  analyticsId: "ana-1",
  companyId: "company-1",
  applicationId: "app-1",
  date: "2026-08-08",
  metrics: [{ key: "sales", label: "Total Sales", value: 52000 }],
  aiSummary: "Sales increased by 12% compared to yesterday.",
  status: "COMPLETED",
  createdAt: "2026-08-08T00:00:00.000Z",
  updatedAt: "2026-08-08T00:00:00.000Z"
};

const fakeRepository = (found: Analytics | null): AnalyticsRepository => ({
  findById: async (companyId, analyticsId) =>
    found && found.companyId === companyId && found.analyticsId === analyticsId ? found : null,
  listByCompany: async () => ({ items: [], total: 0 }),
  listByApplication: async () => []
});

test("returns the analytics record when it exists for the requesting company", async () => {
  const useCase = new GetAnalyticsUseCase(fakeRepository(sample));

  const result = await useCase.execute("company-1", "ana-1");

  assert.deepEqual(result, sample);
});

test("throws 404 NOT_FOUND when the analytics record does not exist", async () => {
  const useCase = new GetAnalyticsUseCase(fakeRepository(null));

  await assert.rejects(
    () => useCase.execute("company-1", "missing-id"),
    (error: unknown) => {
      assert.equal((error as { statusCode?: number }).statusCode, 404);
      assert.equal((error as { code?: string }).code, "NOT_FOUND");
      return true;
    }
  );
});

test("throws 404 NOT_FOUND when the analytics record belongs to a different company (tenant isolation)", async () => {
  const useCase = new GetAnalyticsUseCase(fakeRepository(sample));

  await assert.rejects(
    () => useCase.execute("company-2", "ana-1"),
    (error: unknown) => {
      assert.equal((error as { statusCode?: number }).statusCode, 404);
      return true;
    }
  );
});

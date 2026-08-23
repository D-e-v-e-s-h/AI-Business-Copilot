import assert from "node:assert/strict";
import test from "node:test";

import {
  FirestoreAnalyticsRepository,
  type AnalyticsFirestoreClient
} from "../src/infrastructure/firestore/repository/analytics.repository.js";
import type { Analytics } from "../src/modules/analytics/domain/entities/analytics.entity.js";
import type { AnalyticsRepository } from "../src/modules/analytics/domain/repository/analytics.repository.js";
import { SaveAnalyticsSnapshotUseCase } from "../src/modules/analytics/usecase/save-analytics-snapshot.usecase.js";

/**
 * Behaves like the real store: `save` replaces the document with the same
 * analyticsId, so a duplicate insert would be visible as a second entry.
 */
const createRepository = () => {
  const stored: Analytics[] = [];
  const saveCalls: Analytics[] = [];

  const repository: AnalyticsRepository = {
    save: async (analytics) => {
      saveCalls.push(analytics);
      const index = stored.findIndex((item) => item.analyticsId === analytics.analyticsId);

      if (index === -1) {
        stored.push(analytics);
      } else {
        stored[index] = analytics;
      }
    },
    findByApplicationAndDate: async (companyId, applicationId, date) =>
      stored.find(
        (item) => item.companyId === companyId && item.applicationId === applicationId && item.date === date
      ) ?? null,
    findById: async (companyId, analyticsId) =>
      stored.find((item) => item.analyticsId === analyticsId && item.companyId === companyId) ?? null,
    listByCompany: async () => ({ items: [], total: 0 }),
    listByApplication: async () => []
  };

  return { repository, stored, saved: saveCalls };
};

const input = {
  companyId: "company-1",
  applicationId: "app-1",
  date: "2026-08-23",
  metrics: [{ key: "salesTrend.total", label: "Sales Trend Total", value: 2500 }],
  aiSummary: "Sales increased by 15%."
};

test("persists a snapshot matching the frozen analytics document shape", async () => {
  const { repository, saved } = createRepository();
  const useCase = new SaveAnalyticsSnapshotUseCase(repository);

  const analytics = await useCase.execute(input);

  assert.equal(saved.length, 1);
  assert.deepEqual(saved[0], analytics);
  assert.deepEqual(Object.keys(analytics).sort(), [
    "aiSummary",
    "analyticsId",
    "applicationId",
    "companyId",
    "createdAt",
    "date",
    "metrics",
    "status",
    "updatedAt"
  ]);
});

test("scopes the snapshot to the given company and application and records COMPLETED", async () => {
  const { repository } = createRepository();
  const analytics = await new SaveAnalyticsSnapshotUseCase(repository).execute(input);

  assert.equal(analytics.companyId, "company-1");
  assert.equal(analytics.applicationId, "app-1");
  assert.equal(analytics.date, "2026-08-23");
  assert.equal(analytics.status, "COMPLETED");
  assert.equal(analytics.aiSummary, "Sales increased by 15%.");
  assert.deepEqual(analytics.metrics, input.metrics);
});

test("a first save creates the snapshot with matching timestamps", async () => {
  const { repository, stored } = createRepository();

  const first = await new SaveAnalyticsSnapshotUseCase(repository).execute(input);

  assert.equal(stored.length, 1);
  assert.equal(first.createdAt, first.updatedAt);
  assert.doesNotThrow(() => new Date(first.createdAt).toISOString());
});

test("a repeated save for the same application and date reuses the snapshot instead of duplicating it", async () => {
  const { repository, stored } = createRepository();
  const useCase = new SaveAnalyticsSnapshotUseCase(repository);

  const first = await useCase.execute(input);
  const second = await useCase.execute({
    ...input,
    metrics: [{ key: "salesTrend.total", label: "Sales Trend Total", value: 9999 }],
    aiSummary: "Regenerated summary."
  });

  assert.equal(stored.length, 1);
  assert.equal(second.analyticsId, first.analyticsId);
  assert.equal(second.createdAt, first.createdAt);
  assert.equal(second.aiSummary, "Regenerated summary.");
  assert.deepEqual(second.metrics, [{ key: "salesTrend.total", label: "Sales Trend Total", value: 9999 }]);
  assert.deepEqual(stored[0], second);
});

test("regenerating many times never produces more than one document for that date", async () => {
  const { repository, stored } = createRepository();
  const useCase = new SaveAnalyticsSnapshotUseCase(repository);

  for (let attempt = 0; attempt < 5; attempt += 1) {
    await useCase.execute(input);
  }

  assert.equal(stored.length, 1);
});

test("different dates create separate snapshots", async () => {
  const { repository, stored } = createRepository();
  const useCase = new SaveAnalyticsSnapshotUseCase(repository);

  const first = await useCase.execute({ ...input, date: "2026-08-23" });
  const second = await useCase.execute({ ...input, date: "2026-08-24" });

  assert.equal(stored.length, 2);
  assert.notEqual(first.analyticsId, second.analyticsId);
  assert.deepEqual(
    stored.map((item) => item.date).sort(),
    ["2026-08-23", "2026-08-24"]
  );
});

test("different applications of the same company remain isolated on the same date", async () => {
  const { repository, stored } = createRepository();
  const useCase = new SaveAnalyticsSnapshotUseCase(repository);

  const first = await useCase.execute({ ...input, applicationId: "app-1" });
  const second = await useCase.execute({ ...input, applicationId: "app-2" });

  assert.equal(stored.length, 2);
  assert.notEqual(first.analyticsId, second.analyticsId);
});

test("different companies never share a snapshot, even for the same application and date", async () => {
  const { repository, stored } = createRepository();
  const useCase = new SaveAnalyticsSnapshotUseCase(repository);

  const first = await useCase.execute({ ...input, companyId: "company-1" });
  const second = await useCase.execute({ ...input, companyId: "company-2" });

  assert.equal(stored.length, 2);
  assert.notEqual(first.analyticsId, second.analyticsId);
  assert.equal(first.companyId, "company-1");
  assert.equal(second.companyId, "company-2");
});

/** Filter-aware fake so equality `where` clauses behave like Firestore's. */
const createFirestoreClient = () => {
  const documents = new Map<string, Record<string, unknown>>();
  const collections: string[] = [];

  const buildQuery = (filters: Array<[string, unknown]>): any => ({
    where: (field: string, _op: string, value: unknown) => buildQuery([...filters, [field, value]]),
    get: async () => ({
      docs: [...documents.values()]
        .filter((data) => filters.every(([field, value]) => data[field] === value))
        .map((data) => ({ exists: true, data: () => data }))
    })
  });

  const client: AnalyticsFirestoreClient = {
    collection: (name: string) => {
      collections.push(name);

      return {
        ...buildQuery([]),
        doc: (id: string) => ({
          set: async (data: Record<string, unknown>) => {
            documents.set(id, data);
          },
          get: async () => {
            const data = documents.get(id);

            return { exists: Boolean(data), data: () => data };
          }
        })
      };
    }
  };

  return { client, documents, collections };
};

test("Firestore repository writes the snapshot into the analytics collection and reads it back", async () => {
  const { client, collections } = createFirestoreClient();
  const repository = new FirestoreAnalyticsRepository(client);

  const analytics = await new SaveAnalyticsSnapshotUseCase(repository).execute(input);

  assert.deepEqual([...new Set(collections)], ["analytics"]);
  assert.deepEqual(await repository.findById("company-1", analytics.analyticsId), analytics);
});

test("Firestore repository keeps a single document across repeated generations for the same date", async () => {
  const { client, documents } = createFirestoreClient();
  const useCase = new SaveAnalyticsSnapshotUseCase(new FirestoreAnalyticsRepository(client));

  const first = await useCase.execute(input);
  const second = await useCase.execute({ ...input, aiSummary: "Regenerated." });

  assert.equal(documents.size, 1);
  assert.equal(second.analyticsId, first.analyticsId);
  assert.equal(documents.get(first.analyticsId)?.aiSummary, "Regenerated.");
});

test("findByApplicationAndDate is scoped by company, application and date", async () => {
  const { client } = createFirestoreClient();
  const repository = new FirestoreAnalyticsRepository(client);
  const useCase = new SaveAnalyticsSnapshotUseCase(repository);

  await useCase.execute(input);

  assert.notEqual(await repository.findByApplicationAndDate("company-1", "app-1", "2026-08-23"), null);
  assert.equal(await repository.findByApplicationAndDate("company-2", "app-1", "2026-08-23"), null);
  assert.equal(await repository.findByApplicationAndDate("company-1", "app-2", "2026-08-23"), null);
  assert.equal(await repository.findByApplicationAndDate("company-1", "app-1", "2026-08-24"), null);
});

test("another company regenerating the same date cannot overwrite the first company's snapshot", async () => {
  const { client, documents } = createFirestoreClient();
  const repository = new FirestoreAnalyticsRepository(client);
  const useCase = new SaveAnalyticsSnapshotUseCase(repository);

  const first = await useCase.execute({ ...input, companyId: "company-1", aiSummary: "Company one." });
  const second = await useCase.execute({ ...input, companyId: "company-2", aiSummary: "Company two." });

  assert.equal(documents.size, 2);
  assert.notEqual(second.analyticsId, first.analyticsId);
  assert.equal(documents.get(first.analyticsId)?.aiSummary, "Company one.");
});

test("a saved snapshot is not readable by another company", async () => {
  const { client } = createFirestoreClient();
  const repository = new FirestoreAnalyticsRepository(client);

  const analytics = await new SaveAnalyticsSnapshotUseCase(repository).execute(input);

  assert.equal(await repository.findById("company-2", analytics.analyticsId), null);
});

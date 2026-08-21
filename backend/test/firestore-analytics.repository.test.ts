import assert from "node:assert/strict";
import test from "node:test";

import type { Analytics } from "../src/modules/analytics/domain/entities/analytics.entity.js";
import {
  FirestoreAnalyticsRepository,
  type AnalyticsFirestoreClient,
  type AnalyticsFirestoreCollection,
  type AnalyticsFirestoreDocumentSnapshot
} from "../src/infrastructure/firestore/repository/analytics.repository.js";

class FakeCollection implements AnalyticsFirestoreCollection {
  public readonly docs = new Map<string, Record<string, unknown>>();

  private filters: Array<{ field: string; op: "==" | ">=" | "<="; value: unknown }> = [];

  public seed(id: string, data: Record<string, unknown>): void {
    this.docs.set(id, data);
  }

  public doc(id: string) {
    return {
      get: async (): Promise<AnalyticsFirestoreDocumentSnapshot> => {
        const data = this.docs.get(id);
        return { exists: data !== undefined, data: () => data };
      }
    };
  }

  public where(field: string, op: "==" | ">=" | "<=", value: unknown): AnalyticsFirestoreCollection {
    const next = new FakeCollection();
    for (const [id, data] of this.docs) {
      next.docs.set(id, data);
    }
    next.filters = [...this.filters, { field, op, value }];
    return next;
  }

  public async get() {
    const docs = [...this.docs.values()].filter((data) =>
      this.filters.every((filter) => {
        const actual = data[filter.field];
        if (filter.op === "==") return actual === filter.value;
        if (filter.op === ">=") return (actual as string) >= (filter.value as string);
        return (actual as string) <= (filter.value as string);
      })
    );
    return { docs: docs.map((data) => ({ exists: true, data: () => data })) };
  }
}

const fakeClient = (collection: FakeCollection): AnalyticsFirestoreClient => ({
  collection: () => collection
});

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

test("findById() returns the record when it belongs to the requesting company", async () => {
  const collection = new FakeCollection();
  collection.seed(sample.analyticsId, sample as unknown as Record<string, unknown>);
  const repository = new FirestoreAnalyticsRepository(fakeClient(collection));

  const found = await repository.findById("company-1", "ana-1");

  assert.deepEqual(found, sample);
});

test("findById() returns null when the document belongs to a different company (tenant isolation)", async () => {
  const collection = new FakeCollection();
  collection.seed(sample.analyticsId, sample as unknown as Record<string, unknown>);
  const repository = new FirestoreAnalyticsRepository(fakeClient(collection));

  const found = await repository.findById("some-other-company", "ana-1");

  assert.equal(found, null);
});

test("findById() returns null when the document does not exist", async () => {
  const collection = new FakeCollection();
  const repository = new FirestoreAnalyticsRepository(fakeClient(collection));

  const found = await repository.findById("company-1", "missing");

  assert.equal(found, null);
});

test("listByCompany() paginates and sorts results newest-date-first, scoped by company", async () => {
  const collection = new FakeCollection();
  const older: Analytics = { ...sample, analyticsId: "ana-1", date: "2026-08-06" };
  const newer: Analytics = { ...sample, analyticsId: "ana-2", date: "2026-08-08" };
  const middle: Analytics = { ...sample, analyticsId: "ana-3", date: "2026-08-07" };
  const otherCompany: Analytics = { ...sample, analyticsId: "ana-4", companyId: "company-2" };

  for (const record of [older, newer, middle, otherCompany]) {
    collection.seed(record.analyticsId, record as unknown as Record<string, unknown>);
  }

  const repository = new FirestoreAnalyticsRepository(fakeClient(collection));

  const page1 = await repository.listByCompany("company-1", { page: 1, limit: 2 });
  assert.equal(page1.total, 3);
  assert.deepEqual(
    page1.items.map((item) => item.analyticsId),
    ["ana-2", "ana-3"]
  );

  const page2 = await repository.listByCompany("company-1", { page: 2, limit: 2 });
  assert.deepEqual(
    page2.items.map((item) => item.analyticsId),
    ["ana-1"]
  );
});

test("listByApplication() scopes by company + application and applies from/to/limit filters", async () => {
  const collection = new FakeCollection();
  const inRange: Analytics = { ...sample, analyticsId: "ana-1", date: "2026-08-05" };
  const beforeRange: Analytics = { ...sample, analyticsId: "ana-2", date: "2026-08-01" };
  const afterRange: Analytics = { ...sample, analyticsId: "ana-3", date: "2026-08-20" };
  const otherApplication: Analytics = { ...sample, analyticsId: "ana-4", applicationId: "app-2", date: "2026-08-05" };
  const otherCompany: Analytics = { ...sample, analyticsId: "ana-5", companyId: "company-2", date: "2026-08-05" };

  for (const record of [inRange, beforeRange, afterRange, otherApplication, otherCompany]) {
    collection.seed(record.analyticsId, record as unknown as Record<string, unknown>);
  }

  const repository = new FirestoreAnalyticsRepository(fakeClient(collection));

  const result = await repository.listByApplication("company-1", "app-1", {
    from: "2026-08-02",
    to: "2026-08-10",
    limit: 20
  });

  assert.deepEqual(
    result.map((item) => item.analyticsId),
    ["ana-1"]
  );
});

test("listByApplication() applies the limit after sorting newest-date-first", async () => {
  const collection = new FakeCollection();
  const first: Analytics = { ...sample, analyticsId: "ana-1", date: "2026-08-01" };
  const second: Analytics = { ...sample, analyticsId: "ana-2", date: "2026-08-05" };
  const third: Analytics = { ...sample, analyticsId: "ana-3", date: "2026-08-03" };

  for (const record of [first, second, third]) {
    collection.seed(record.analyticsId, record as unknown as Record<string, unknown>);
  }

  const repository = new FirestoreAnalyticsRepository(fakeClient(collection));

  const result = await repository.listByApplication("company-1", "app-1", { limit: 2 });

  assert.deepEqual(
    result.map((item) => item.analyticsId),
    ["ana-2", "ana-3"]
  );
});

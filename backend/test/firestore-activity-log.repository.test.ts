import assert from "node:assert/strict";
import test from "node:test";

import { FirestoreActivityLogRepository } from "../src/infrastructure/firestore/repository/activity-log.repository.js";
import type { ActivityLog } from "../src/modules/activity-logs/domain/entities/activity-log.entity.js";
import { FakeFirestore } from "./helpers/firestore.js";

const log = (overrides: Partial<ActivityLog> = {}): ActivityLog => ({
  activityLogId: "log-1",
  companyId: "company-1",
  userId: "user-1",
  action: "UPDATE",
  resource: "INTEGRATION",
  resourceId: "int-1",
  status: "SUCCESS",
  metadata: {},
  createdAt: "2026-08-08T11:45:00.000Z",
  ...overrides
});

const withLogs = async (logs: ActivityLog[]): Promise<{ repository: FirestoreActivityLogRepository; firestore: FakeFirestore }> => {
  const firestore = new FakeFirestore();
  const repository = new FirestoreActivityLogRepository(firestore);

  for (const entry of logs) {
    await repository.save(entry);
  }

  return { repository, firestore };
};

test("save writes to the activity_logs collection", async () => {
  const { firestore } = await withLogs([log()]);

  assert.equal(firestore.count("activity_logs"), 1);
  assert.deepEqual(firestore.documents("activity_logs")[0], { ...log() });
});

test("findById returns the log for its own company", async () => {
  const { repository } = await withLogs([log()]);

  assert.deepEqual(await repository.findById("company-1", "log-1"), log());
});

test("findById returns null for another company's log — no cross-company read", async () => {
  const { repository } = await withLogs([log()]);

  assert.equal(await repository.findById("company-2", "log-1"), null);
});

test("findById returns null for a log that does not exist", async () => {
  const { repository } = await withLogs([log()]);

  assert.equal(await repository.findById("company-1", "missing"), null);
});

test("listByCompany returns only the caller's company, even with no other filters", async () => {
  const { repository } = await withLogs([
    log({ activityLogId: "log-1", companyId: "company-1" }),
    log({ activityLogId: "log-2", companyId: "company-2" }),
    log({ activityLogId: "log-3", companyId: "company-1" })
  ]);

  const result = await repository.listByCompany("company-1", { page: 1, limit: 20 });

  assert.equal(result.total, 2);
  assert.deepEqual(
    result.items.map((item) => item.activityLogId).sort(),
    ["log-1", "log-3"]
  );
});

test("listByCompany isolates tenants in both directions", async () => {
  const { repository } = await withLogs([
    log({ activityLogId: "log-1", companyId: "company-1" }),
    log({ activityLogId: "log-2", companyId: "company-2" })
  ]);

  const first = await repository.listByCompany("company-1", { page: 1, limit: 20 });
  const second = await repository.listByCompany("company-2", { page: 1, limit: 20 });

  assert.deepEqual(first.items.map((item) => item.activityLogId), ["log-1"]);
  assert.deepEqual(second.items.map((item) => item.activityLogId), ["log-2"]);
});

test("filters by userId within the company", async () => {
  const { repository } = await withLogs([
    log({ activityLogId: "log-1", userId: "usr_001" }),
    log({ activityLogId: "log-2", userId: "usr_002" })
  ]);

  const result = await repository.listByCompany("company-1", { userId: "usr_001", page: 1, limit: 20 });

  assert.deepEqual(result.items.map((item) => item.activityLogId), ["log-1"]);
});

test("a userId filter never widens scope beyond the company", async () => {
  const { repository } = await withLogs([
    log({ activityLogId: "log-1", companyId: "company-2", userId: "usr_001" })
  ]);

  const result = await repository.listByCompany("company-1", { userId: "usr_001", page: 1, limit: 20 });

  assert.equal(result.total, 0);
});

test("filters by action and by resource", async () => {
  const { repository } = await withLogs([
    log({ activityLogId: "log-1", action: "CREATE", resource: "INTEGRATION" }),
    log({ activityLogId: "log-2", action: "UPDATE", resource: "INTEGRATION" }),
    log({ activityLogId: "log-3", action: "UPDATE", resource: "REPORT_SETTINGS" })
  ]);

  const byAction = await repository.listByCompany("company-1", { action: "UPDATE", page: 1, limit: 20 });
  const byResource = await repository.listByCompany("company-1", { resource: "REPORT_SETTINGS", page: 1, limit: 20 });

  assert.deepEqual(byAction.items.map((item) => item.activityLogId).sort(), ["log-2", "log-3"]);
  assert.deepEqual(byResource.items.map((item) => item.activityLogId), ["log-3"]);
});

test("filters combine — the Excalidraw's own example query", async () => {
  // "GET /api/activity-logs?resource=REPORT_SETTINGS&action=UPDATE&page=1&limit=20"
  const { repository } = await withLogs([
    log({ activityLogId: "log-1", action: "UPDATE", resource: "REPORT_SETTINGS" }),
    log({ activityLogId: "log-2", action: "CREATE", resource: "REPORT_SETTINGS" }),
    log({ activityLogId: "log-3", action: "UPDATE", resource: "INTEGRATION" })
  ]);

  const result = await repository.listByCompany("company-1", {
    action: "UPDATE",
    resource: "REPORT_SETTINGS",
    page: 1,
    limit: 20
  });

  assert.deepEqual(result.items.map((item) => item.activityLogId), ["log-1"]);
});

test("all five filters combine at once", async () => {
  const { repository } = await withLogs([
    log({
      activityLogId: "match",
      userId: "usr_001",
      action: "GENERATE",
      resource: "REPORT",
      createdAt: "2026-08-05T09:00:00.000Z"
    }),
    log({ activityLogId: "wrong-user", userId: "usr_002", action: "GENERATE", resource: "REPORT", createdAt: "2026-08-05T09:00:00.000Z" }),
    log({ activityLogId: "wrong-date", userId: "usr_001", action: "GENERATE", resource: "REPORT", createdAt: "2026-09-05T09:00:00.000Z" })
  ]);

  const result = await repository.listByCompany("company-1", {
    userId: "usr_001",
    action: "GENERATE",
    resource: "REPORT",
    from: "2026-08-01",
    to: "2026-08-10",
    page: 1,
    limit: 20
  });

  assert.deepEqual(result.items.map((item) => item.activityLogId), ["match"]);
});

test("the date range includes logs written on its own end date", async () => {
  // The regression this pins: comparing an ISO createdAt against a bare
  // YYYY-MM-DD `to` would drop everything that happened on the last day.
  const { repository } = await withLogs([
    log({ activityLogId: "first-day", createdAt: "2026-08-01T00:00:00.000Z" }),
    log({ activityLogId: "last-day", createdAt: "2026-08-10T23:30:00.000Z" }),
    log({ activityLogId: "before", createdAt: "2026-07-31T23:59:59.000Z" }),
    log({ activityLogId: "after", createdAt: "2026-08-11T00:00:01.000Z" })
  ]);

  const result = await repository.listByCompany("company-1", { from: "2026-08-01", to: "2026-08-10", page: 1, limit: 20 });

  assert.deepEqual(result.items.map((item) => item.activityLogId).sort(), ["first-day", "last-day"]);
});

test("a single-day range returns that day's logs", async () => {
  const { repository } = await withLogs([
    log({ activityLogId: "in", createdAt: "2026-08-08T13:00:00.000Z" }),
    log({ activityLogId: "out", createdAt: "2026-08-09T00:00:00.000Z" })
  ]);

  const result = await repository.listByCompany("company-1", { from: "2026-08-08", to: "2026-08-08", page: 1, limit: 20 });

  assert.deepEqual(result.items.map((item) => item.activityLogId), ["in"]);
});

test("orders newest first", async () => {
  const { repository } = await withLogs([
    log({ activityLogId: "older", createdAt: "2026-08-01T10:00:00.000Z" }),
    log({ activityLogId: "newest", createdAt: "2026-08-09T10:00:00.000Z" }),
    log({ activityLogId: "middle", createdAt: "2026-08-05T10:00:00.000Z" })
  ]);

  const result = await repository.listByCompany("company-1", { page: 1, limit: 20 });

  assert.deepEqual(result.items.map((item) => item.activityLogId), ["newest", "middle", "older"]);
});

test("identical timestamps are broken deterministically by id, so pagination cannot repeat or skip", async () => {
  const sameInstant = "2026-08-08T11:45:00.000Z";
  const { repository } = await withLogs([
    log({ activityLogId: "log-a", createdAt: sameInstant }),
    log({ activityLogId: "log-b", createdAt: sameInstant }),
    log({ activityLogId: "log-c", createdAt: sameInstant })
  ]);

  const first = await repository.listByCompany("company-1", { page: 1, limit: 3 });
  const second = await repository.listByCompany("company-1", { page: 1, limit: 3 });

  assert.deepEqual(first.items.map((item) => item.activityLogId), ["log-c", "log-b", "log-a"]);
  assert.deepEqual(
    first.items.map((item) => item.activityLogId),
    second.items.map((item) => item.activityLogId)
  );
});

test("paginates while reporting the unpaginated total", async () => {
  const logs = Array.from({ length: 25 }, (_value, index) =>
    log({
      activityLogId: `log-${String(index).padStart(2, "0")}`,
      createdAt: `2026-08-${String((index % 28) + 1).padStart(2, "0")}T10:00:00.000Z`
    })
  );
  const { repository } = await withLogs(logs);

  const page1 = await repository.listByCompany("company-1", { page: 1, limit: 10 });
  const page2 = await repository.listByCompany("company-1", { page: 2, limit: 10 });
  const page3 = await repository.listByCompany("company-1", { page: 3, limit: 10 });

  assert.equal(page1.total, 25);
  assert.equal(page1.items.length, 10);
  assert.equal(page2.items.length, 10);
  assert.equal(page3.items.length, 5);

  // No document appears on two pages.
  const seen = [...page1.items, ...page2.items, ...page3.items].map((item) => item.activityLogId);
  assert.equal(new Set(seen).size, 25);
});

test("a page beyond the end is empty but still reports the total", async () => {
  const { repository } = await withLogs([log()]);

  const result = await repository.listByCompany("company-1", { page: 5, limit: 20 });

  assert.deepEqual(result.items, []);
  assert.equal(result.total, 1);
});

test("round-trips metadata unchanged", async () => {
  const { repository } = await withLogs([
    log({ metadata: { applicationName: "Inventory ERP", toolCount: 12, updatedFields: ["reportTime"] } })
  ]);

  const stored = await repository.findById("company-1", "log-1");

  assert.deepEqual(stored?.metadata, { applicationName: "Inventory ERP", toolCount: 12, updatedFields: ["reportTime"] });
});

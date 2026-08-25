import assert from "node:assert/strict";
import test from "node:test";

import type { ActivityLog } from "../src/modules/activity-logs/domain/entities/activity-log.entity.js";
import type {
  ActivityLogRepository,
  ListActivityLogsFilter
} from "../src/modules/activity-logs/domain/repository/activity-log.repository.js";
import { GetActivityLogUseCase } from "../src/modules/activity-logs/usecase/get-activity-log.usecase.js";
import { ListActivityLogsUseCase } from "../src/modules/activity-logs/usecase/list-activity-logs.usecase.js";
import { RecordActivityUseCase } from "../src/modules/activity-logs/usecase/record-activity.usecase.js";

const sample = (overrides: Partial<ActivityLog> = {}): ActivityLog => ({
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

type RecordingRepository = ActivityLogRepository & {
  saved: ActivityLog[];
  filters: ListActivityLogsFilter[];
};

const fakeRepository = (options: { items?: ActivityLog[]; total?: number; found?: ActivityLog | null } = {}): RecordingRepository => {
  const repository: RecordingRepository = {
    saved: [],
    filters: [],
    save: async (activityLog) => {
      repository.saved.push(activityLog);
    },
    findById: async () => options.found ?? null,
    listByCompany: async (_companyId, filter) => {
      repository.filters.push(filter);

      return { items: options.items ?? [], total: options.total ?? (options.items?.length ?? 0) };
    }
  };

  return repository;
};

/* ------------------------------------------------------------------ record */

test("record persists a log with a generated id, a timestamp and SUCCESS by default", async () => {
  const repository = fakeRepository();
  const useCase = new RecordActivityUseCase(repository);

  await useCase.record({
    companyId: "company-1",
    userId: "user-1",
    action: "CREATE",
    resource: "INTEGRATION",
    resourceId: "int-1",
    metadata: { applicationName: "Inventory ERP" }
  });

  const [stored] = repository.saved;
  assert.ok(stored);
  assert.equal(typeof stored.activityLogId, "string");
  assert.ok(stored.activityLogId.length > 0);
  assert.equal(stored.status, "SUCCESS");
  assert.equal(stored.companyId, "company-1");
  assert.equal(stored.userId, "user-1");
  assert.equal(stored.action, "CREATE");
  assert.equal(stored.resource, "INTEGRATION");
  assert.equal(stored.resourceId, "int-1");
  assert.deepEqual(stored.metadata, { applicationName: "Inventory ERP" });
  assert.ok(!Number.isNaN(Date.parse(stored.createdAt)));
});

test("record generates a distinct id per entry", async () => {
  const repository = fakeRepository();
  const useCase = new RecordActivityUseCase(repository);
  const entry = { companyId: "c1", userId: "u1", action: "CREATE", resource: "INTEGRATION", resourceId: "int-1" } as const;

  await useCase.record(entry);
  await useCase.record(entry);

  assert.notEqual(repository.saved[0]?.activityLogId, repository.saved[1]?.activityLogId);
});

test("record sanitizes metadata before it reaches the repository", async () => {
  const repository = fakeRepository();
  const useCase = new RecordActivityUseCase(repository);

  await useCase.record({
    companyId: "company-1",
    userId: "user-1",
    action: "UPDATE",
    resource: "INTEGRATION",
    resourceId: "int-1",
    metadata: { apiKey: "sk-live-123", response: { rows: [1, 2] }, applicationName: "Inventory ERP" }
  });

  assert.deepEqual(repository.saved[0]?.metadata, { applicationName: "Inventory ERP" });
});

test("record honours an explicit status", async () => {
  const repository = fakeRepository();
  const useCase = new RecordActivityUseCase(repository);

  await useCase.record({
    companyId: "c1",
    userId: "u1",
    action: "GENERATE",
    resource: "REPORT",
    resourceId: "ana-1",
    status: "FAILURE"
  });

  assert.equal(repository.saved[0]?.status, "FAILURE");
});

test("record never rejects when the repository fails — decision D5", async () => {
  // The whole point of the port's contract: a business operation that has
  // already succeeded must not be failed by an audit write.
  const repository: ActivityLogRepository = {
    save: async () => {
      throw new Error("Firestore unavailable");
    },
    findById: async () => null,
    listByCompany: async () => ({ items: [], total: 0 })
  };
  const useCase = new RecordActivityUseCase(repository);
  const originalError = console.error;
  const logged: unknown[][] = [];
  console.error = (...args: unknown[]) => logged.push(args);

  try {
    await assert.doesNotReject(() =>
      useCase.record({ companyId: "c1", userId: "u1", action: "CREATE", resource: "INTEGRATION", resourceId: "int-1" })
    );
  } finally {
    console.error = originalError;
  }

  // The failure is still visible: an audit trail that stops recording silently
  // is worse than one that fails loudly.
  assert.equal(logged.length, 1);
  const message = logged[0]?.join(" ") ?? "";
  assert.match(message, /Failed to record activity log/);
  assert.match(message, /Firestore unavailable/);
});

test("a logging failure logs identifiers only, never the metadata", async () => {
  const repository: ActivityLogRepository = {
    save: async () => {
      throw new Error("boom");
    },
    findById: async () => null,
    listByCompany: async () => ({ items: [], total: 0 })
  };
  const useCase = new RecordActivityUseCase(repository);
  const originalError = console.error;
  const logged: unknown[][] = [];
  console.error = (...args: unknown[]) => logged.push(args);

  try {
    await useCase.record({
      companyId: "company-1",
      userId: "user-1",
      action: "UPDATE",
      resource: "INTEGRATION",
      resourceId: "int-1",
      metadata: { applicationName: "Very Secret Customer Name" }
    });
  } finally {
    console.error = originalError;
  }

  const message = logged[0]?.join(" ") ?? "";
  assert.match(message, /company-1/);
  assert.match(message, /int-1/);
  assert.doesNotMatch(message, /Very Secret Customer Name/);
});

/* -------------------------------------------------------------------- list */

test("list returns pagination metadata alongside the items", async () => {
  const repository = fakeRepository({ items: [sample()], total: 45 });
  const useCase = new ListActivityLogsUseCase(repository);

  const result = await useCase.execute({ companyId: "company-1", page: 2, limit: 20 });

  assert.equal(result.items.length, 1);
  assert.equal(result.total, 45);
  assert.equal(result.page, 2);
  assert.equal(result.limit, 20);
  assert.equal(result.totalPages, 3);
});

test("list passes every frozen filter through to the repository, combined", async () => {
  const repository = fakeRepository();
  const useCase = new ListActivityLogsUseCase(repository);

  await useCase.execute({
    companyId: "company-1",
    userId: "usr_001",
    action: "UPDATE",
    resource: "REPORT_SETTINGS",
    from: "2026-08-01",
    to: "2026-08-10",
    page: 1,
    limit: 20
  });

  assert.deepEqual(repository.filters[0], {
    userId: "usr_001",
    action: "UPDATE",
    resource: "REPORT_SETTINGS",
    from: "2026-08-01",
    to: "2026-08-10",
    page: 1,
    limit: 20
  });
});

test("list scopes the read by the caller's company", async () => {
  let capturedCompanyId: string | undefined;
  const repository: ActivityLogRepository = {
    save: async () => undefined,
    findById: async () => null,
    listByCompany: async (companyId) => {
      capturedCompanyId = companyId;

      return { items: [], total: 0 };
    }
  };

  await new ListActivityLogsUseCase(repository).execute({ companyId: "company-1", page: 1, limit: 20 });

  assert.equal(capturedCompanyId, "company-1");
});

test("list rejects a reversed date range with 400 VALIDATION_ERROR before querying", async () => {
  const repository = fakeRepository();
  const useCase = new ListActivityLogsUseCase(repository);

  await assert.rejects(
    () => useCase.execute({ companyId: "company-1", from: "2026-08-10", to: "2026-08-01", page: 1, limit: 20 }),
    (error: unknown) => {
      assert.equal((error as { statusCode?: number }).statusCode, 400);
      assert.equal((error as { code?: string }).code, "VALIDATION_ERROR");
      return true;
    }
  );

  // An empty page would be indistinguishable from "nothing happened".
  assert.equal(repository.filters.length, 0);
});

test("list accepts a half-open or single-day range", async () => {
  const repository = fakeRepository();
  const useCase = new ListActivityLogsUseCase(repository);

  await useCase.execute({ companyId: "c1", from: "2026-08-01", page: 1, limit: 20 });
  await useCase.execute({ companyId: "c1", to: "2026-08-01", page: 1, limit: 20 });
  await useCase.execute({ companyId: "c1", from: "2026-08-01", to: "2026-08-01", page: 1, limit: 20 });

  assert.equal(repository.filters.length, 3);
});

/* --------------------------------------------------------------------- get */

test("get returns the log when it belongs to the caller's company", async () => {
  const found = sample();
  const useCase = new GetActivityLogUseCase(fakeRepository({ found }));

  assert.deepEqual(await useCase.execute("company-1", "log-1"), found);
});

test("get throws 404 NOT_FOUND when the repository reports nothing", async () => {
  // The repository returns null both for a missing log and for one owned by
  // another company, so the two are indistinguishable to a caller.
  const useCase = new GetActivityLogUseCase(fakeRepository({ found: null }));

  await assert.rejects(
    () => useCase.execute("company-1", "log-1"),
    (error: unknown) => {
      assert.equal((error as { statusCode?: number }).statusCode, 404);
      assert.equal((error as { code?: string }).code, "NOT_FOUND");
      return true;
    }
  );
});

test("get passes the caller's company to the repository", async () => {
  let captured: [string, string] | undefined;
  const repository: ActivityLogRepository = {
    save: async () => undefined,
    findById: async (companyId, activityLogId) => {
      captured = [companyId, activityLogId];

      return sample();
    },
    listByCompany: async () => ({ items: [], total: 0 })
  };

  await new GetActivityLogUseCase(repository).execute("company-1", "log-1");

  assert.deepEqual(captured, ["company-1", "log-1"]);
});

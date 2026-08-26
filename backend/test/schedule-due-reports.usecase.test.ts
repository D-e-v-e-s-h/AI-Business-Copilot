import assert from "node:assert/strict";
import test from "node:test";

import type { ReportSettings } from "../src/modules/report-settings/domain/entities/report-settings.entity.js";
import { ListActiveReportSettingsUseCase } from "../src/modules/report-settings/usecase/list-active-report-settings.usecase.js";
import type { ReportSettingsRepository } from "../src/modules/report-settings/domain/repository/report-settings.repository.js";
import { buildReportJobId, type ReportJobPayload } from "../src/modules/reports/domain/entities/report-job.entity.js";
import type { ReportQueuePort } from "../src/modules/reports/domain/ports/report-queue.js";
import { ScheduleDueReportsUseCase } from "../src/modules/reports/usecase/schedule-due-reports.usecase.js";

const settings = (overrides: Partial<ReportSettings> = {}): ReportSettings => ({
  reportSettingId: "rs-1",
  companyId: "company-1",
  applicationId: "app-1",
  isEnabled: true,
  reportTime: "08:00",
  timezone: "UTC",
  reportFrequency: "DAILY",
  deliveryChannel: "WHATSAPP",
  deliveryDestination: "+919876543210",
  selectedSections: ["salesTrend"],
  sectionToolMapping: { salesTrend: "tool-1" },
  sectionFieldMapping: { salesTrend: { labelField: "month", valueField: "total_sales" } },
  createdAt: "2026-08-01T00:00:00.000Z",
  updatedAt: "2026-08-01T00:00:00.000Z",
  ...overrides
});

/**
 * Stands in for BullMQ: remembers job ids so a repeat enqueue is a duplicate,
 * and lets a test mark a job as permanently failed and recoverable.
 */
const createQueue = () => {
  const jobs = new Map<string, { payload: ReportJobPayload; failed: boolean }>();
  const payloads: ReportJobPayload[] = [];

  const queue: ReportQueuePort & {
    jobs: typeof jobs;
    payloads: ReportJobPayload[];
    markFailed(jobId: string): void;
  } = {
    jobs,
    payloads,
    markFailed: (jobId) => {
      const job = jobs.get(jobId);

      if (job) {
        job.failed = true;
      }
    },
    enqueue: async (payload) => {
      const jobId = buildReportJobId(payload);
      const existing = jobs.get(jobId);

      if (existing && !existing.failed) {
        return { status: "DUPLICATE", jobId };
      }

      jobs.set(jobId, { payload, failed: false });
      payloads.push(payload);

      return { status: existing ? "RECOVERED" : "ENQUEUED", jobId };
    }
  };

  return queue;
};

const createActiveSettings = (items: ReportSettings[]) => ({ execute: async () => items });

const NOON_UTC = new Date("2026-08-23T12:00:00.000Z");

const emptyCounts = { enqueued: 0, recovered: 0, notDue: 0, duplicates: 0, failed: 0 };

test("enqueues a job for a due report setting", async () => {
  const queue = createQueue();
  const useCase = new ScheduleDueReportsUseCase(createActiveSettings([settings()]), queue);

  const result = await useCase.execute(NOON_UTC);

  assert.deepEqual(result, { ...emptyCounts, scanned: 1, enqueued: 1, failures: [] });
  assert.equal(queue.payloads.length, 1);
});

test("does not enqueue before the configured reportTime", async () => {
  const queue = createQueue();
  const useCase = new ScheduleDueReportsUseCase(createActiveSettings([settings({ reportTime: "23:00" })]), queue);

  const result = await useCase.execute(NOON_UTC);

  assert.deepEqual(result, { ...emptyCounts, scanned: 1, notDue: 1, failures: [] });
  assert.equal(queue.payloads.length, 0);
});

test("does not enqueue a disabled report setting even if one reaches the scheduler", async () => {
  const queue = createQueue();
  const useCase = new ScheduleDueReportsUseCase(createActiveSettings([settings({ isEnabled: false })]), queue);

  const result = await useCase.execute(NOON_UTC);

  assert.equal(result.enqueued, 0);
  assert.equal(result.notDue, 1);
});

test("does not back-fill a report enabled after today's reportTime", async () => {
  const queue = createQueue();
  const useCase = new ScheduleDueReportsUseCase(
    // Enabled at 11:00 UTC, an hour after the 08:00 report time.
    createActiveSettings([settings({ updatedAt: "2026-08-23T11:00:00.000Z" })]),
    queue
  );

  const sameDay = await useCase.execute(NOON_UTC);
  const nextDay = await useCase.execute(new Date("2026-08-24T08:00:00.000Z"));

  assert.equal(sameDay.notDue, 1);
  assert.equal(sameDay.enqueued, 0);
  assert.equal(nextDay.enqueued, 1);
  assert.equal(queue.payloads[0]?.reportDate, "2026-08-24");
});

test("uses each setting's own timezone rather than one shared clock", async () => {
  const queue = createQueue();
  const useCase = new ScheduleDueReportsUseCase(
    createActiveSettings([
      // 12:00 UTC is 17:30 in Kolkata (due) and 08:00 in New York (due at 08:00),
      // but only 04:00 in Los Angeles (not yet due).
      settings({ reportSettingId: "rs-kolkata", timezone: "Asia/Kolkata" }),
      settings({ reportSettingId: "rs-newyork", timezone: "America/New_York" }),
      settings({ reportSettingId: "rs-la", timezone: "America/Los_Angeles" })
    ]),
    queue
  );

  const result = await useCase.execute(NOON_UTC);

  assert.equal(result.enqueued, 2);
  assert.equal(result.notDue, 1);
  assert.deepEqual(
    queue.payloads.map((item) => item.reportSettingId).sort(),
    ["rs-kolkata", "rs-newyork"]
  );
});

test("queues the local report date, not the server's UTC date", async () => {
  const queue = createQueue();
  const useCase = new ScheduleDueReportsUseCase(
    createActiveSettings([settings({ timezone: "Asia/Kolkata", reportTime: "01:00" })]),
    queue
  );

  // 20:00 UTC on 2026-08-23 is already 01:30 on 2026-08-24 in Kolkata.
  await useCase.execute(new Date("2026-08-23T20:00:00.000Z"));

  assert.equal(queue.payloads[0]?.reportDate, "2026-08-24");
});

test("scans report settings of every company and keeps their identifiers apart", async () => {
  const queue = createQueue();
  const useCase = new ScheduleDueReportsUseCase(
    createActiveSettings([
      settings({ reportSettingId: "rs-1", companyId: "company-1", applicationId: "app-1" }),
      settings({ reportSettingId: "rs-2", companyId: "company-2", applicationId: "app-2" }),
      settings({ reportSettingId: "rs-3", companyId: "company-3", applicationId: "app-3" })
    ]),
    queue
  );

  const result = await useCase.execute(NOON_UTC);

  assert.equal(result.enqueued, 3);
  assert.deepEqual(
    queue.payloads.map((item) => `${item.companyId}/${item.applicationId}/${item.reportSettingId}`),
    ["company-1/app-1/rs-1", "company-2/app-2/rs-2", "company-3/app-3/rs-3"]
  );
});

test("a second scan on the same report date does not queue the report twice", async () => {
  const queue = createQueue();
  const useCase = new ScheduleDueReportsUseCase(createActiveSettings([settings()]), queue);

  const first = await useCase.execute(NOON_UTC);
  const second = await useCase.execute(new Date("2026-08-23T12:01:00.000Z"));
  const third = await useCase.execute(new Date("2026-08-23T23:59:00.000Z"));

  assert.equal(first.enqueued, 1);
  assert.deepEqual([second.enqueued, second.duplicates], [0, 1]);
  assert.deepEqual([third.enqueued, third.duplicates], [0, 1]);
  assert.equal(queue.jobs.size, 1);
});

test("a permanently failed report is recovered by a later scan, on the same report date", async () => {
  const queue = createQueue();
  const useCase = new ScheduleDueReportsUseCase(createActiveSettings([settings()]), queue);

  await useCase.execute(NOON_UTC);
  queue.markFailed("report-rs-1-2026-08-23");

  const recovery = await useCase.execute(new Date("2026-08-23T18:00:00.000Z"));

  assert.deepEqual([recovery.enqueued, recovery.recovered, recovery.duplicates], [0, 1, 0]);
  assert.equal(queue.payloads.length, 2);
  assert.equal(queue.payloads[1]?.reportDate, "2026-08-23", "recovery keeps the original report date");
  assert.equal(queue.jobs.size, 1, "recovery replaces the job rather than adding a second one");
});

test("a recovered report is deduplicated again once it is queued", async () => {
  const queue = createQueue();
  const useCase = new ScheduleDueReportsUseCase(createActiveSettings([settings()]), queue);

  await useCase.execute(NOON_UTC);
  queue.markFailed("report-rs-1-2026-08-23");
  await useCase.execute(new Date("2026-08-23T18:00:00.000Z"));

  const afterRecovery = await useCase.execute(new Date("2026-08-23T19:00:00.000Z"));

  assert.deepEqual([afterRecovery.enqueued, afterRecovery.recovered, afterRecovery.duplicates], [0, 0, 1]);
  assert.equal(queue.payloads.length, 2);
});

test("the next local date is a new job", async () => {
  const queue = createQueue();
  const useCase = new ScheduleDueReportsUseCase(createActiveSettings([settings()]), queue);

  await useCase.execute(NOON_UTC);
  const nextDay = await useCase.execute(new Date("2026-08-24T12:00:00.000Z"));

  assert.equal(nextDay.enqueued, 1);
  assert.deepEqual([...queue.jobs.keys()], ["report-rs-1-2026-08-23", "report-rs-1-2026-08-24"]);
});

test("the job payload carries identifiers only", async () => {
  const queue = createQueue();
  const useCase = new ScheduleDueReportsUseCase(
    createActiveSettings([
      settings({
        // Nothing beyond the four identifiers may reach the queue, whatever
        // the settings document happens to contain.
        sectionToolMapping: { salesTrend: "tool-secret" },
        sectionFieldMapping: { salesTrend: { labelField: "month", valueField: "total_sales" } }
      })
    ]),
    queue
  );

  await useCase.execute(NOON_UTC);

  assert.deepEqual(Object.keys(queue.payloads[0] ?? {}).sort(), [
    "applicationId",
    "companyId",
    "reportDate",
    "reportSettingId"
  ]);
  assert.deepEqual(queue.payloads[0], {
    reportSettingId: "rs-1",
    companyId: "company-1",
    applicationId: "app-1",
    reportDate: "2026-08-23"
  });
});

test("one tenant's queue failure does not stop the rest of the scan and is reported", async () => {
  const failing: ReportQueuePort = {
    enqueue: async (item) => {
      if (item.companyId === "company-2") {
        throw new Error("redis unavailable");
      }

      return { status: "ENQUEUED", jobId: buildReportJobId(item) };
    }
  };

  const useCase = new ScheduleDueReportsUseCase(
    createActiveSettings([
      settings({ reportSettingId: "rs-1", companyId: "company-1", applicationId: "app-1" }),
      settings({ reportSettingId: "rs-2", companyId: "company-2", applicationId: "app-2" }),
      settings({ reportSettingId: "rs-3", companyId: "company-3", applicationId: "app-3" })
    ]),
    failing
  );

  const result = await useCase.execute(NOON_UTC);

  assert.equal(result.scanned, 3);
  assert.equal(result.enqueued, 2);
  assert.equal(result.failed, 1);
  assert.deepEqual(result.failures, [
    {
      reportSettingId: "rs-2",
      companyId: "company-2",
      applicationId: "app-2",
      reportDate: "2026-08-23",
      reason: "redis unavailable"
    }
  ]);
});

test("a reported failure carries identifiers and a reason only", async () => {
  const failing: ReportQueuePort = {
    enqueue: async () => {
      throw new Error("connection refused");
    }
  };
  const useCase = new ScheduleDueReportsUseCase(createActiveSettings([settings()]), failing);

  const [failure] = (await useCase.execute(NOON_UTC)).failures;

  assert.deepEqual(Object.keys(failure ?? {}).sort(), [
    "applicationId",
    "companyId",
    "reason",
    "reportDate",
    "reportSettingId"
  ]);
});

test("a non-Error rejection is still reported rather than crashing the scan", async () => {
  const failing: ReportQueuePort = {
    enqueue: async () => {
      throw "boom";
    }
  };
  const useCase = new ScheduleDueReportsUseCase(createActiveSettings([settings(), settings({ reportSettingId: "rs-2" })]), failing);

  const result = await useCase.execute(NOON_UTC);

  assert.equal(result.failed, 2);
  assert.equal(result.failures[0]?.reason, "Unknown queueing error.");
});

test("an empty scan is not an error", async () => {
  const queue = createQueue();
  const useCase = new ScheduleDueReportsUseCase(createActiveSettings([]), queue);

  assert.deepEqual(await useCase.execute(NOON_UTC), { ...emptyCounts, scanned: 0, failures: [] });
});

test("ListActiveReportSettingsUseCase reads only the cross-tenant repository query", async () => {
  const calls: string[] = [];
  const repository = {
    create: async () => {
      calls.push("create");
    },
    update: async () => {
      calls.push("update");
    },
    findById: async () => {
      calls.push("findById");
      return null;
    },
    findByApplication: async () => {
      calls.push("findByApplication");
      return null;
    },
    listEnabledAcrossCompanies: async () => {
      calls.push("listEnabledAcrossCompanies");
      return [settings({ companyId: "company-1" }), settings({ reportSettingId: "rs-2", companyId: "company-2" })];
    }
  } satisfies ReportSettingsRepository;

  const active = await new ListActiveReportSettingsUseCase(repository).execute();

  assert.deepEqual(calls, ["listEnabledAcrossCompanies"]);
  assert.deepEqual(active.map((item) => item.companyId), ["company-1", "company-2"]);
});

import assert from "node:assert/strict";
import test from "node:test";

import {
  BullMqReportQueue,
  createReportSchedulerProcessor,
  REPORT_JOB_ATTEMPTS,
  REPORT_JOB_BACKOFF_MS,
  REPORT_JOB_NAME,
  REPORT_JOB_RECOVERY_COOLDOWN_MS,
  REPORT_JOB_RETENTION_SECONDS,
  REPORT_QUEUE_NAME,
  REPORT_SCHEDULER_CRON,
  REPORT_SCHEDULER_QUEUE_NAME,
  type ReportQueueClient,
  type ReportQueueJob,
  type ReportQueueJobOptions
} from "../src/infrastructure/queue/report-queue.js";
import { buildReportJobId, type ReportJobPayload } from "../src/modules/reports/domain/entities/report-job.entity.js";
import type { ScheduleDueReportsResult } from "../src/modules/reports/usecase/schedule-due-reports.usecase.js";

const payload: ReportJobPayload = {
  reportSettingId: "rs-1",
  companyId: "company-1",
  applicationId: "app-1",
  reportDate: "2026-08-23"
};

type FakeJob = ReportQueueJob & { state: string; removed: boolean };

/** Fake BullMQ queue: job ids are unique, exactly as BullMQ enforces them. */
const createQueueClient = () => {
  const added: Array<{ name: string; data: ReportJobPayload; options: ReportQueueJobOptions }> = [];
  const jobs = new Map<string, FakeJob>();

  const client: ReportQueueClient & {
    added: typeof added;
    jobs: Map<string, FakeJob>;
    seedJob(jobId: string, state: string, finishedOn?: number | null, removeFails?: boolean): FakeJob;
  } = {
    added,
    jobs,
    seedJob: (jobId, state, finishedOn, removeFails = false) => {
      const job: FakeJob = {
        state,
        removed: false,
        finishedOn,
        getState: async () => job.state,
        remove: async () => {
          if (removeFails) {
            throw new Error("job is locked");
          }

          job.removed = true;
          jobs.delete(jobId);

          return undefined;
        }
      };

      jobs.set(jobId, job);

      return job;
    },
    getJob: async (jobId) => jobs.get(jobId),
    add: async (name, data, options) => {
      if (jobs.has(options.jobId)) {
        return undefined;
      }

      added.push({ name, data, options });
      client.seedJob(options.jobId, "waiting");

      return { id: options.jobId };
    }
  };

  return client;
};

const hoursAgo = (hours: number): number => Date.now() - hours * 3_600_000;

test("queue and job names are fixed", () => {
  assert.equal(REPORT_QUEUE_NAME, "report-generation");
  assert.equal(REPORT_JOB_NAME, "generate-report");
  assert.equal(REPORT_SCHEDULER_QUEUE_NAME, "report-scheduler");
  assert.equal(REPORT_SCHEDULER_CRON, "* * * * *");
});

test("the job id is BullMQ-safe: no colon, and never all digits", () => {
  const jobId = buildReportJobId(payload);

  assert.equal(jobId, "report-rs-1-2026-08-23");
  assert.ok(!jobId.includes(":"), "BullMQ rejects custom ids containing ':'");
  assert.notEqual(`${Number.parseInt(jobId, 10)}`, jobId, "BullMQ rejects all-digit custom ids");
});

test("the job id is deterministic and unique per report setting and date", () => {
  const uuid = "2043f75c-dc4b-4e86-9d3b-bf49aac186ec";

  assert.equal(buildReportJobId(payload), buildReportJobId({ ...payload }));
  assert.notEqual(buildReportJobId(payload), buildReportJobId({ ...payload, reportDate: "2026-08-24" }));
  assert.notEqual(buildReportJobId(payload), buildReportJobId({ ...payload, reportSettingId: "rs-2" }));
  assert.equal(
    buildReportJobId({ ...payload, reportSettingId: uuid }),
    `report-${uuid}-2026-08-23`,
    "a real randomUUID report setting id stays colon-free"
  );
});

test("enqueue adds one job under a deterministic id", async () => {
  const client = createQueueClient();

  const result = await new BullMqReportQueue(client).enqueue(payload);

  assert.deepEqual(result, { status: "ENQUEUED", jobId: "report-rs-1-2026-08-23" });
  assert.equal(client.added.length, 1);
  assert.equal(client.added[0]?.name, REPORT_JOB_NAME);
  assert.equal(client.added[0]?.options.jobId, buildReportJobId(payload));
});

test("enqueue puts only the identifiers on the queue", async () => {
  const client = createQueueClient();

  await new BullMqReportQueue(client).enqueue(payload);

  assert.deepEqual(client.added[0]?.data, payload);
  assert.deepEqual(Object.keys(client.added[0]?.data ?? {}).sort(), [
    "applicationId",
    "companyId",
    "reportDate",
    "reportSettingId"
  ]);
});

test("enqueue applies a bounded retry with backoff", async () => {
  const client = createQueueClient();

  await new BullMqReportQueue(client).enqueue(payload);

  const options = client.added[0]?.options;

  assert.equal(options?.attempts, REPORT_JOB_ATTEMPTS);
  assert.equal(REPORT_JOB_ATTEMPTS, 3, "one attempt plus the architecture's MAX_RETRIES = 2");
  assert.deepEqual(options?.backoff, { type: "exponential", delay: REPORT_JOB_BACKOFF_MS });
});

test("finished jobs are retained long enough to keep the id reserved for the report date", async () => {
  const client = createQueueClient();

  await new BullMqReportQueue(client).enqueue(payload);

  const options = client.added[0]?.options;

  assert.deepEqual(options?.removeOnComplete, { age: REPORT_JOB_RETENTION_SECONDS });
  assert.deepEqual(options?.removeOnFail, { age: REPORT_JOB_RETENTION_SECONDS });
  assert.ok(REPORT_JOB_RETENTION_SECONDS >= 86_400, "must outlive a single report date in any timezone");
});

test("a second enqueue for the same setting and date is reported as a duplicate", async () => {
  const client = createQueueClient();
  const queue = new BullMqReportQueue(client);

  await queue.enqueue(payload);
  const second = await queue.enqueue(payload);

  assert.deepEqual(second, { status: "DUPLICATE", jobId: "report-rs-1-2026-08-23" });
  assert.equal(client.added.length, 1);
});

test("a different report date or report setting is a different job", async () => {
  const client = createQueueClient();
  const queue = new BullMqReportQueue(client);

  await queue.enqueue(payload);
  await queue.enqueue({ ...payload, reportDate: "2026-08-24" });
  await queue.enqueue({ ...payload, reportSettingId: "rs-2" });

  assert.deepEqual(
    client.added.map((job) => job.options.jobId),
    ["report-rs-1-2026-08-23", "report-rs-1-2026-08-24", "report-rs-2-2026-08-23"]
  );
});

test("two schedulers racing on the same job id still add it only once", async () => {
  const client = createQueueClient();
  const queue = new BullMqReportQueue(client);

  await Promise.all([queue.enqueue(payload), queue.enqueue(payload)]);

  // Both pre-checks can miss, but BullMQ ignores an add for an existing id.
  assert.equal(client.jobs.size, 1);
  assert.equal(client.added.length, 1);
});

test("an active or waiting job is never replaced", async () => {
  for (const state of ["waiting", "active", "delayed"]) {
    const client = createQueueClient();
    const job = client.seedJob(buildReportJobId(payload), state);

    const result = await new BullMqReportQueue(client).enqueue(payload);

    assert.equal(result.status, "DUPLICATE", `expected ${state} to be treated as a duplicate`);
    assert.equal(job.removed, false);
    assert.equal(client.added.length, 0);
  }
});

test("a completed job stays deduplicated no matter how old it is", async () => {
  const client = createQueueClient();
  const job = client.seedJob(buildReportJobId(payload), "completed", hoursAgo(47));

  const result = await new BullMqReportQueue(client).enqueue(payload);

  assert.equal(result.status, "DUPLICATE");
  assert.equal(job.removed, false);
  assert.equal(client.added.length, 0);
});

test("a permanently failed job is re-queued once the recovery cooldown has passed", async () => {
  const client = createQueueClient();
  const failed = client.seedJob(buildReportJobId(payload), "failed", hoursAgo(2));

  const result = await new BullMqReportQueue(client).enqueue(payload);

  assert.deepEqual(result, { status: "RECOVERED", jobId: "report-rs-1-2026-08-23" });
  assert.equal(failed.removed, true);
  assert.equal(client.added.length, 1);
  assert.deepEqual(client.added[0]?.data, payload, "recovery keeps the original report date");
});

test("a freshly failed job is not re-queued, so recovery cannot become a retry loop", async () => {
  const client = createQueueClient();
  const failed = client.seedJob(buildReportJobId(payload), "failed", Date.now() - 60_000);

  const result = await new BullMqReportQueue(client).enqueue(payload);

  assert.equal(result.status, "DUPLICATE");
  assert.equal(failed.removed, false);
  assert.equal(client.added.length, 0);
  assert.ok(
    REPORT_JOB_RECOVERY_COOLDOWN_MS > REPORT_JOB_ATTEMPTS * REPORT_JOB_BACKOFF_MS * 2,
    "the cooldown must outlast the worker's own bounded retry window"
  );
});

test("a failed job with no finishedOn is left alone rather than recovered every tick", async () => {
  const client = createQueueClient();
  client.seedJob(buildReportJobId(payload), "failed", null);

  assert.equal((await new BullMqReportQueue(client).enqueue(payload)).status, "DUPLICATE");
  assert.equal(client.added.length, 0);
});

test("recovery that loses the race to another scheduler adds nothing", async () => {
  const client = createQueueClient();
  client.seedJob(buildReportJobId(payload), "failed", hoursAgo(2), true);

  const result = await new BullMqReportQueue(client).enqueue(payload);

  assert.equal(result.status, "DUPLICATE");
  assert.equal(client.added.length, 0);
});

test("a recovered job runs once and is deduplicated again afterwards", async () => {
  const client = createQueueClient();
  client.seedJob(buildReportJobId(payload), "failed", hoursAgo(2));
  const queue = new BullMqReportQueue(client);

  assert.equal((await queue.enqueue(payload)).status, "RECOVERED");
  assert.equal((await queue.enqueue(payload)).status, "DUPLICATE");
  assert.equal(client.added.length, 1);
});

const schedulerResult = (overrides: Partial<ScheduleDueReportsResult> = {}): ScheduleDueReportsResult => ({
  scanned: 0,
  enqueued: 0,
  recovered: 0,
  notDue: 0,
  duplicates: 0,
  failed: 0,
  failures: [],
  ...overrides
});

const createLogger = () => {
  const info: unknown[][] = [];
  const error: unknown[][] = [];

  return {
    info: (...args: unknown[]) => void info.push(args),
    error: (...args: unknown[]) => void error.push(args),
    infoCalls: info,
    errorCalls: error
  };
};

test("the scheduler processor runs one scan per tick", async () => {
  let scans = 0;
  const processor = createReportSchedulerProcessor(
    async () => ({
      execute: async () => {
        scans += 1;

        return schedulerResult();
      }
    }),
    createLogger()
  );

  await processor();
  await processor();

  assert.equal(scans, 2);
});

test("the scheduler processor logs every report it could not queue", async () => {
  const logger = createLogger();
  const processor = createReportSchedulerProcessor(
    async () => ({
      execute: async () =>
        schedulerResult({
          scanned: 2,
          enqueued: 1,
          failed: 1,
          failures: [
            {
              reportSettingId: "rs-2",
              companyId: "company-2",
              applicationId: "app-2",
              reportDate: "2026-08-23",
              reason: "redis unavailable"
            }
          ]
        })
    }),
    logger
  );

  await processor();

  assert.equal(logger.errorCalls.length, 1);
  assert.equal(logger.errorCalls[0]?.[0], "Report scheduling failed");
  assert.deepEqual(logger.errorCalls[0]?.[1], {
    reportSettingId: "rs-2",
    companyId: "company-2",
    applicationId: "app-2",
    reportDate: "2026-08-23",
    reason: "redis unavailable"
  });
  assert.equal(logger.infoCalls.length, 1, "an eventful scan is summarised");
});

test("a quiet tick logs nothing", async () => {
  const logger = createLogger();
  const processor = createReportSchedulerProcessor(
    async () => ({ execute: async () => schedulerResult({ scanned: 5, notDue: 4, duplicates: 1 }) }),
    logger
  );

  await processor();

  assert.equal(logger.errorCalls.length, 0);
  assert.equal(logger.infoCalls.length, 0);
});

test("the scheduler processor builds its use case only when a tick runs", async () => {
  let built = 0;
  const processor = createReportSchedulerProcessor(async () => {
    built += 1;

    return { execute: async () => schedulerResult() };
  }, createLogger());

  assert.equal(built, 0, "creating the processor must not construct the composition root");

  await processor();

  assert.equal(built, 1);
});

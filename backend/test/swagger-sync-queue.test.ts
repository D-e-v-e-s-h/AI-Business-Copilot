import assert from "node:assert/strict";
import test from "node:test";

import {
  buildSwaggerSyncJobId,
  parseSwaggerSyncJobPayload,
  SWAGGER_SYNC_BUCKET_MS,
  type SwaggerSyncJobPayload
} from "../src/modules/integrations/domain/entities/swagger-sync-job.entity.js";
import {
  BullMqSwaggerSyncQueue,
  createSwaggerSyncJobProcessor,
  createSwaggerSyncSchedulerProcessor,
  SWAGGER_SYNC_CRON,
  SWAGGER_SYNC_JOB_ATTEMPTS,
  SWAGGER_SYNC_JOB_NAME,
  SWAGGER_SYNC_JOB_RETENTION_SECONDS,
  type SwaggerSyncQueueClient,
  type SwaggerSyncQueueJobOptions
} from "../src/infrastructure/queue/swagger-sync-queue.js";
import { RunSwaggerSyncJobUseCase } from "../src/modules/integrations/usecase/run-swagger-sync-job.usecase.js";
import type { SwaggerSyncResult } from "../src/modules/integrations/usecase/swagger-sync.usecase.js";

const payload: SwaggerSyncJobPayload = { companyId: "company-1", integrationId: "app-1" };

const at = (iso: string): Date => new Date(iso);

type FakeQueue = SwaggerSyncQueueClient & {
  jobs: Map<string, SwaggerSyncJobPayload>;
  added: Array<{ name: string; data: SwaggerSyncJobPayload; options: SwaggerSyncQueueJobOptions }>;
};

const fakeQueue = (): FakeQueue => {
  const queue: FakeQueue = {
    jobs: new Map(),
    added: [],
    getJob: async (jobId: string) => queue.jobs.get(jobId) ?? undefined,
    add: async (name, data, options) => {
      queue.jobs.set(options.jobId, data);
      queue.added.push({ name, data, options });
    }
  };

  return queue;
};

// ---------------------------------------------------------------- job id

test("the job id is deterministic for one integration within a scheduling window", () => {
  assert.equal(
    buildSwaggerSyncJobId(payload, at("2026-08-24T06:00:00.000Z")),
    buildSwaggerSyncJobId(payload, at("2026-08-24T11:59:59.999Z"))
  );
});

test("the job id changes in the next scheduling window", () => {
  assert.notEqual(
    buildSwaggerSyncJobId(payload, at("2026-08-24T11:59:59.999Z")),
    buildSwaggerSyncJobId(payload, at("2026-08-24T12:00:00.000Z"))
  );
});

test("different integrations never share a job id within the same window", () => {
  const other: SwaggerSyncJobPayload = { companyId: "company-2", integrationId: "app-2" };

  assert.notEqual(buildSwaggerSyncJobId(payload, at("2026-08-24T06:00:00.000Z")), buildSwaggerSyncJobId(other, at("2026-08-24T06:00:00.000Z")));
});

test("the job id is colon-free and never all-digits, as BullMQ requires", () => {
  const jobId = buildSwaggerSyncJobId(payload, at("2026-08-24T06:00:00.000Z"));

  assert.ok(!jobId.includes(":"));
  assert.ok(!/^\d+$/.test(jobId));
  assert.match(jobId, /^swagger-sync-app-1-\d+$/);
});

test("the bucket size matches the 6-hour cron cadence", () => {
  assert.equal(SWAGGER_SYNC_BUCKET_MS, 6 * 60 * 60 * 1000);
  assert.equal(SWAGGER_SYNC_CRON, "0 */6 * * *");
});

test("finished jobs are retained longer than one scheduling window, so the id stays reserved", () => {
  assert.ok(SWAGGER_SYNC_JOB_RETENTION_SECONDS * 1000 > SWAGGER_SYNC_BUCKET_MS);
});

// ---------------------------------------------------------------- payload

test("a valid payload parses to exactly the two identifiers", () => {
  assert.deepEqual(parseSwaggerSyncJobPayload({ companyId: "company-1", integrationId: "app-1" }), payload);
});

test("a payload carrying an extra field is rejected, so a token can never be processed", () => {
  assert.equal(
    parseSwaggerSyncJobPayload({ companyId: "company-1", integrationId: "app-1", bearerToken: "leaked" }),
    null
  );
});

test("a payload with a missing or blank identifier is rejected", () => {
  assert.equal(parseSwaggerSyncJobPayload({ companyId: "company-1" }), null);
  assert.equal(parseSwaggerSyncJobPayload({ companyId: "  ", integrationId: "app-1" }), null);
  assert.equal(parseSwaggerSyncJobPayload({ companyId: "company-1", integrationId: 42 }), null);
});

test("a non-object payload is rejected", () => {
  for (const value of [null, undefined, "app-1", 7, [], [payload]]) {
    assert.equal(parseSwaggerSyncJobPayload(value), null, `expected ${JSON.stringify(value)} to be rejected`);
  }
});

// ---------------------------------------------------------------- queue adapter

test("enqueue adds a job with bounded attempts and exponential backoff", async () => {
  const queue = fakeQueue();

  const result = await new BullMqSwaggerSyncQueue(queue).enqueue(payload, at("2026-08-24T06:00:00.000Z"));

  assert.equal(result.status, "ENQUEUED");
  assert.equal(queue.added.length, 1);
  assert.equal(queue.added[0]!.name, SWAGGER_SYNC_JOB_NAME);
  assert.deepEqual(queue.added[0]!.data, payload);
  assert.equal(queue.added[0]!.options.attempts, SWAGGER_SYNC_JOB_ATTEMPTS);
  assert.equal(queue.added[0]!.options.attempts, 3);
  assert.equal(queue.added[0]!.options.backoff.type, "exponential");
});

test("a repeated tick within the same window does not queue a second job", async () => {
  const queue = fakeQueue();
  const adapter = new BullMqSwaggerSyncQueue(queue);

  const first = await adapter.enqueue(payload, at("2026-08-24T06:00:00.000Z"));
  const second = await adapter.enqueue(payload, at("2026-08-24T06:00:30.000Z"));
  const third = await adapter.enqueue(payload, at("2026-08-24T09:00:00.000Z"));

  assert.equal(first.status, "ENQUEUED");
  assert.equal(second.status, "DUPLICATE");
  assert.equal(third.status, "DUPLICATE");
  assert.equal(queue.added.length, 1);
});

test("the next scheduling window queues the integration again", async () => {
  const queue = fakeQueue();
  const adapter = new BullMqSwaggerSyncQueue(queue);

  await adapter.enqueue(payload, at("2026-08-24T06:00:00.000Z"));
  const next = await adapter.enqueue(payload, at("2026-08-24T12:00:00.000Z"));

  assert.equal(next.status, "ENQUEUED");
  assert.equal(queue.added.length, 2);
});

test("two integrations are queued independently in the same window", async () => {
  const queue = fakeQueue();
  const adapter = new BullMqSwaggerSyncQueue(queue);

  await adapter.enqueue(payload, at("2026-08-24T06:00:00.000Z"));
  await adapter.enqueue({ companyId: "company-2", integrationId: "app-2" }, at("2026-08-24T06:00:00.000Z"));

  assert.equal(queue.added.length, 2);
});

// ---------------------------------------------------------------- processors

const aResult = (): SwaggerSyncResult => ({
  status: "UNCHANGED",
  companyId: "company-1",
  integrationId: "app-1",
  toolCount: null
});

test("the job processor builds its use case lazily, only when a job is processed", async () => {
  let built = 0;
  const processor = createSwaggerSyncJobProcessor(async () => {
    built += 1;

    return { execute: async () => aResult() };
  });

  assert.equal(built, 0);

  await processor({ data: payload });

  assert.equal(built, 1);
});

test("the job processor hands the raw job data to the use case", async () => {
  let received: unknown;
  const processor = createSwaggerSyncJobProcessor(async () => ({
    execute: async (jobData: unknown) => {
      received = jobData;

      return aResult();
    }
  }));

  await processor({ data: payload });

  assert.deepEqual(received, payload);
});

test("the worker rejects a malformed payload before any sync is attempted", async () => {
  let syncCalled = false;
  const useCase = new RunSwaggerSyncJobUseCase({
    execute: async () => {
      syncCalled = true;

      return aResult();
    }
  });

  await assert.rejects(
    () => useCase.execute({ companyId: "company-1", integrationId: "app-1", bearerToken: "leaked" }),
    (error: unknown) => {
      assert.equal((error as { statusCode?: number }).statusCode, 400);
      return true;
    }
  );

  assert.equal(syncCalled, false);
});

test("the worker passes the payload's own companyId and integrationId to the sync use case", async () => {
  const calls: Array<[string, string]> = [];
  const useCase = new RunSwaggerSyncJobUseCase({
    execute: async (companyId: string, integrationId: string) => {
      calls.push([companyId, integrationId]);

      return aResult();
    }
  });

  await useCase.execute({ companyId: "company-2", integrationId: "app-9" });

  assert.deepEqual(calls, [["company-2", "app-9"]]);
});

test("a sync failure propagates out of the worker so BullMQ's bounded retry applies", async () => {
  const useCase = new RunSwaggerSyncJobUseCase({
    execute: async () => {
      throw new Error("swagger host unreachable");
    }
  });

  await assert.rejects(() => useCase.execute(payload), /swagger host unreachable/);
});

test("the scheduler processor logs each enqueue failure with identifiers and a reason only", async () => {
  const errors: unknown[] = [];
  const infos: unknown[] = [];
  const processor = createSwaggerSyncSchedulerProcessor(
    async () => ({
      execute: async () => ({
        scanned: 2,
        enqueued: 1,
        duplicates: 0,
        failed: 1,
        failures: [{ companyId: "company-2", integrationId: "app-2", reason: "redis unavailable" }]
      })
    }),
    {
      info: (message: string, ...details: unknown[]) => infos.push([message, ...details]),
      error: (message: string, ...details: unknown[]) => errors.push([message, ...details])
    }
  );

  await processor();

  assert.equal(errors.length, 1);
  assert.deepEqual(errors[0], [
    "Swagger sync scheduling failed",
    { companyId: "company-2", integrationId: "app-2", reason: "redis unavailable" }
  ]);
  assert.equal(infos.length, 1);
});

test("a scan that queued nothing new logs nothing", async () => {
  const logged: unknown[] = [];
  const processor = createSwaggerSyncSchedulerProcessor(
    async () => ({
      execute: async () => ({ scanned: 3, enqueued: 0, duplicates: 3, failed: 0, failures: [] })
    }),
    {
      info: (message: string) => logged.push(message),
      error: (message: string) => logged.push(message)
    }
  );

  await processor();

  assert.deepEqual(logged, []);
});

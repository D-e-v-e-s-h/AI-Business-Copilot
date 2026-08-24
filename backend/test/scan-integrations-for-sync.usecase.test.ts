import assert from "node:assert/strict";
import test from "node:test";

import type { Integration } from "../src/modules/integrations/domain/entities/integration.entity.js";
import type { SwaggerSyncJobPayload } from "../src/modules/integrations/domain/entities/swagger-sync-job.entity.js";
import type {
  SwaggerSyncEnqueueResult,
  SwaggerSyncQueuePort
} from "../src/modules/integrations/domain/ports/swagger-sync-queue.js";
import { ScanIntegrationsForSyncUseCase } from "../src/modules/integrations/usecase/scan-integrations-for-sync.usecase.js";
import { anIntegration } from "./helpers/fixtures.js";

const now = new Date("2026-08-24T06:00:00.000Z");

type RecordingQueue = SwaggerSyncQueuePort & { enqueued: SwaggerSyncJobPayload[]; clocks: Date[] };

const recordingQueue = (
  respond: (payload: SwaggerSyncJobPayload) => SwaggerSyncEnqueueResult | Error = () => ({
    status: "ENQUEUED",
    jobId: "job"
  })
): RecordingQueue => {
  const queue: RecordingQueue = {
    enqueued: [],
    clocks: [],
    enqueue: async (payload, clock) => {
      queue.enqueued.push(payload);
      queue.clocks.push(clock);

      const outcome = respond(payload);

      if (outcome instanceof Error) {
        throw outcome;
      }

      return outcome;
    }
  };

  return queue;
};

const scannerFor = (integrations: Integration[]) => ({ execute: async () => integrations });

test("queues one job per syncable integration", async () => {
  const queue = recordingQueue();
  const useCase = new ScanIntegrationsForSyncUseCase(
    scannerFor([anIntegration(), anIntegration({ integrationId: "app-2", status: "FAILED" })]),
    queue
  );

  const result = await useCase.execute(now);

  assert.equal(result.scanned, 2);
  assert.equal(result.enqueued, 2);
  assert.equal(result.duplicates, 0);
  assert.equal(result.failed, 0);
  assert.deepEqual(result.failures, []);
});

test("the queued payload carries the two identifiers only — never credentials or a Swagger URL", async () => {
  const queue = recordingQueue();
  const useCase = new ScanIntegrationsForSyncUseCase(
    scannerFor([anIntegration({ credentials: { bearerToken: "super-secret-integration-token" } })]),
    queue
  );

  await useCase.execute(now);

  assert.deepEqual(queue.enqueued, [{ companyId: "company-1", integrationId: "app-1" }]);

  const serialized = JSON.stringify(queue.enqueued);
  assert.ok(!serialized.includes("super-secret-integration-token"));
  assert.ok(!serialized.includes("swagger.json"));
  assert.ok(!serialized.includes("hash-1"));
});

test("each integration is queued with its own tenant identifiers", async () => {
  const queue = recordingQueue();
  const useCase = new ScanIntegrationsForSyncUseCase(
    scannerFor([
      anIntegration({ companyId: "company-1", integrationId: "app-1" }),
      anIntegration({ companyId: "company-2", integrationId: "app-2" })
    ]),
    queue
  );

  await useCase.execute(now);

  assert.deepEqual(queue.enqueued, [
    { companyId: "company-1", integrationId: "app-1" },
    { companyId: "company-2", integrationId: "app-2" }
  ]);
});

test("the injected clock is handed to the queue, so the job window is deterministic", async () => {
  const queue = recordingQueue();
  const useCase = new ScanIntegrationsForSyncUseCase(scannerFor([anIntegration()]), queue);

  await useCase.execute(now);

  assert.deepEqual(queue.clocks, [now]);
});

test("an already-queued integration is counted as a duplicate, not queued twice", async () => {
  const queue = recordingQueue(() => ({ status: "DUPLICATE", jobId: "job" }));
  const useCase = new ScanIntegrationsForSyncUseCase(scannerFor([anIntegration()]), queue);

  const result = await useCase.execute(now);

  assert.equal(result.enqueued, 0);
  assert.equal(result.duplicates, 1);
});

test("one tenant's queue failure is isolated and never stops the rest of the scan", async () => {
  const queue = recordingQueue((payload) =>
    payload.integrationId === "app-2" ? new Error("redis unavailable") : { status: "ENQUEUED", jobId: "job" }
  );
  const useCase = new ScanIntegrationsForSyncUseCase(
    scannerFor([
      anIntegration({ integrationId: "app-1" }),
      anIntegration({ companyId: "company-2", integrationId: "app-2" }),
      anIntegration({ integrationId: "app-3" })
    ]),
    queue
  );

  const result = await useCase.execute(now);

  assert.equal(result.scanned, 3);
  assert.equal(result.enqueued, 2);
  assert.equal(result.failed, 1);
  assert.deepEqual(result.failures, [
    { companyId: "company-2", integrationId: "app-2", reason: "redis unavailable" }
  ]);
});

test("a reported failure contains identifiers and a reason only, so it is safe to log verbatim", async () => {
  const queue = recordingQueue(() => new Error("redis unavailable"));
  const useCase = new ScanIntegrationsForSyncUseCase(
    scannerFor([anIntegration({ credentials: { bearerToken: "super-secret-integration-token" } })]),
    queue
  );

  const result = await useCase.execute(now);

  assert.deepEqual(Object.keys(result.failures[0]!).sort(), ["companyId", "integrationId", "reason"]);
  assert.ok(!JSON.stringify(result.failures).includes("super-secret-integration-token"));
});

test("an empty scan reports nothing and queues nothing", async () => {
  const queue = recordingQueue();
  const useCase = new ScanIntegrationsForSyncUseCase(scannerFor([]), queue);

  const result = await useCase.execute(now);

  assert.deepEqual(result, { scanned: 0, enqueued: 0, duplicates: 0, failed: 0, failures: [] });
  assert.deepEqual(queue.enqueued, []);
});

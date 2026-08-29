import assert from "node:assert/strict";
import test from "node:test";

import { AesGcmCredentialsCipher } from "../src/infrastructure/crypto/credentials-cipher.js";
import { FirestoreIntegrationRepository } from "../src/infrastructure/firestore/repository/integration.repository.js";
import { HttpSwaggerFetcher } from "../src/infrastructure/api-client/http-swagger-fetcher.js";
import {
  BullMqSwaggerSyncQueue,
  createSwaggerSyncJobProcessor,
  createSwaggerSyncSchedulerProcessor,
  type SwaggerSyncQueueClient,
  type SwaggerSyncQueueJobOptions
} from "../src/infrastructure/queue/swagger-sync-queue.js";
import { RedisToolCacheRepository } from "../src/infrastructure/redis/tool-cache.repository.js";
import { RedisToolRegistryRepository } from "../src/infrastructure/redis/tool-registry.repository.js";
import type { Integration } from "../src/modules/integrations/domain/entities/integration.entity.js";
import type { SwaggerSyncJobPayload } from "../src/modules/integrations/domain/entities/swagger-sync-job.entity.js";
import { ListSyncableIntegrationsUseCase } from "../src/modules/integrations/usecase/list-syncable-integrations.usecase.js";
import { RunSwaggerSyncJobUseCase } from "../src/modules/integrations/usecase/run-swagger-sync-job.usecase.js";
import { ScanIntegrationsForSyncUseCase } from "../src/modules/integrations/usecase/scan-integrations-for-sync.usecase.js";
import { SwaggerSyncUseCase } from "../src/modules/integrations/usecase/swagger-sync.usecase.js";
import { SwaggerToolPipeline } from "../src/modules/integrations/usecase/swagger-tool-pipeline.js";
import { FakeFirestore } from "./helpers/firestore.js";
import { anIntegration, testEncryptionKey } from "./helpers/fixtures.js";
import { CustomerApi, type ReceivedRequest } from "./helpers/http.js";
import { FakeRedis } from "./helpers/redis.js";
import { loopbackRequester } from "./helpers/loopback-requester.js";

/**
 * Milestone 18 end to end, with only the true outer edges stood in for:
 *
 *   ScanIntegrationsForSyncUseCase (real)
 *     → BullMqSwaggerSyncQueue (real)  → fake BullMQ client
 *     → createSwaggerSyncJobProcessor (real)
 *     → RunSwaggerSyncJobUseCase (real)
 *     → SwaggerSyncUseCase (real)
 *         → FirestoreIntegrationRepository (real) → in-memory Firestore
 *         → SwaggerToolPipeline (real) → HttpSwaggerFetcher (real)
 *                                      → a real local node:http Swagger host
 *         → RedisToolCacheRepository (real) → in-memory Redis
 *
 * Tools are read back through `RedisToolRegistryRepository` — the repository
 * the LangGraph workflow and the Reports pipeline actually use — so the test
 * proves the sync writes into the same store those consumers read from.
 */

const ONE_CYCLE_MS = 6 * 60 * 60 * 1000;

const swaggerDocument = (extraPaths: Record<string, unknown> = {}) => ({
  openapi: "3.0.0",
  info: { title: "Inventory ERP", version: "1.0.0" },
  paths: {
    "/products/low-stock": {
      get: { operationId: "getLowStockProducts", summary: "Returns all products below minimum stock", parameters: [] }
    },
    ...extraPaths
  }
});

type Harness = {
  firestore: FakeFirestore;
  redis: FakeRedis;
  swaggerHost: CustomerApi;
  registry: RedisToolRegistryRepository;
  repository: FirestoreIntegrationRepository;
  scan: (now: Date) => Promise<{ scanned: number; enqueued: number; duplicates: number; failed: number }>;
  drain: () => Promise<void>;
  cycle: (now: Date) => Promise<void>;
  queued: SwaggerSyncJobPayload[];
  swaggerRequests: ReceivedRequest[];
  read: (companyId: string, integrationId: string) => Promise<Integration | null>;
};

const buildHarness = async (
  respond: (attempt: number) => { status: number; body?: unknown }
): Promise<Harness & { stop: () => Promise<void> }> => {
  const swaggerHost = new CustomerApi((_request, attempt) => respond(attempt));
  await swaggerHost.start();

  const firestore = new FakeFirestore();
  const redis = new FakeRedis();
  const repository = new FirestoreIntegrationRepository(firestore, new AesGcmCredentialsCipher(testEncryptionKey));
  const pipeline = new SwaggerToolPipeline(new HttpSwaggerFetcher(loopbackRequester), new RedisToolCacheRepository(redis));

  const swaggerSync = new SwaggerSyncUseCase(repository, pipeline);
  const runJob = new RunSwaggerSyncJobUseCase(swaggerSync);

  // A fake BullMQ client: real id uniqueness, real payload round-trip, no Redis.
  const jobs = new Map<string, SwaggerSyncJobPayload>();
  const pending: SwaggerSyncJobPayload[] = [];
  const queued: SwaggerSyncJobPayload[] = [];

  const queueClient: SwaggerSyncQueueClient = {
    getJob: async (jobId: string) => jobs.get(jobId) ?? undefined,
    add: async (_name: string, data: SwaggerSyncJobPayload, options: SwaggerSyncQueueJobOptions) => {
      jobs.set(options.jobId, data);
      pending.push(data);
      queued.push(data);
    }
  };

  const scanUseCase = new ScanIntegrationsForSyncUseCase(
    new ListSyncableIntegrationsUseCase(repository),
    new BullMqSwaggerSyncQueue(queueClient)
  );

  const processor = createSwaggerSyncJobProcessor(async () => runJob);

  const drain = async (): Promise<void> => {
    while (pending.length > 0) {
      const data = pending.shift()!;

      // Failures are swallowed here the way BullMQ would record them; the test
      // asserts the resulting integration state instead.
      await processor({ data }).catch(() => undefined);
    }
  };

  return {
    firestore,
    redis,
    swaggerHost,
    repository,
    registry: new RedisToolRegistryRepository(redis),
    queued,
    swaggerRequests: swaggerHost.received,
    scan: async (now: Date) => {
      const scheduler = createSwaggerSyncSchedulerProcessor(async () => ({
        execute: async (clock?: Date) => scanUseCase.execute(clock ?? now)
      }), { info: () => undefined, error: () => undefined });

      return scheduler();
    },
    drain,
    cycle: async (now: Date) => {
      const scheduler = createSwaggerSyncSchedulerProcessor(async () => ({
        execute: async (clock?: Date) => scanUseCase.execute(clock ?? now)
      }), { info: () => undefined, error: () => undefined });

      await scheduler();
      await drain();
    },
    read: async (companyId: string, integrationId: string) => repository.findById(companyId, integrationId),
    stop: async () => swaggerHost.stop()
  };
};

const seed = async (harness: Harness, integration: Integration): Promise<void> => {
  await harness.repository.create({ ...integration, swaggerUrl: `${harness.swaggerHost.baseUrl}/swagger.json` });
};

test("first cycle: an ACTIVE integration with no stored hash gets its initial tool set", async (t) => {
  const harness = await buildHarness(() => ({ status: 200, body: swaggerDocument() }));
  t.after(() => harness.stop());

  await seed(harness, anIntegration({ swaggerHash: null, lastSyncedAt: null }));

  await harness.cycle(new Date("2026-08-24T06:00:00.000Z"));

  const synced = await harness.read("company-1", "app-1");
  assert.equal(synced!.status, "ACTIVE");
  assert.equal(typeof synced!.swaggerHash, "string");
  assert.equal(typeof synced!.lastSyncedAt, "string");

  const tools = await harness.registry.listByApplication("app-1");
  assert.equal(tools.length, 1);
  assert.equal(tools[0]!.toolName, "getLowStockProducts");
  assert.equal(tools[0]!.applicationId, "app-1");
});

test("second cycle with an unchanged document regenerates nothing but advances lastSyncedAt", async (t) => {
  const harness = await buildHarness(() => ({ status: 200, body: swaggerDocument() }));
  t.after(() => harness.stop());

  await seed(harness, anIntegration({ swaggerHash: null, lastSyncedAt: null }));

  await harness.cycle(new Date("2026-08-24T06:00:00.000Z"));
  const afterFirst = await harness.read("company-1", "app-1");
  const toolsAfterFirst = await harness.registry.listByApplication("app-1");

  await harness.cycle(new Date("2026-08-24T12:00:00.000Z"));
  const afterSecond = await harness.read("company-1", "app-1");
  const toolsAfterSecond = await harness.registry.listByApplication("app-1");

  assert.equal(afterSecond!.swaggerHash, afterFirst!.swaggerHash);
  assert.notEqual(afterSecond!.lastSyncedAt, afterFirst!.lastSyncedAt);
  assert.deepEqual(toolsAfterSecond, toolsAfterFirst);
});

test("a changed document regenerates the set while unchanged operations keep their toolIds", async (t) => {
  let changed = false;
  const harness = await buildHarness(() => ({
    status: 200,
    body: changed
      ? swaggerDocument({ "/orders": { get: { operationId: "listOrders", summary: "Returns all orders", parameters: [] } } })
      : swaggerDocument()
  }));
  t.after(() => harness.stop());

  await seed(harness, anIntegration({ swaggerHash: null, lastSyncedAt: null }));

  await harness.cycle(new Date("2026-08-24T06:00:00.000Z"));
  const before = await harness.registry.listByApplication("app-1");
  const mappedToolId = before[0]!.toolId;

  changed = true;
  await harness.cycle(new Date("2026-08-24T12:00:00.000Z"));

  const after = await harness.registry.listByApplication("app-1");
  assert.equal(after.length, 2);

  // The exact guarantee report_settings.sectionToolMapping depends on: an
  // endpoint that survived the Swagger change is still resolvable by the very
  // toolId a report setting stored before the regeneration.
  const resolved = await harness.registry.getById("app-1", mappedToolId);
  assert.ok(resolved, "a mapped toolId must still resolve after regeneration");
  assert.equal(resolved!.endpoint, "/products/low-stock");

  const updated = await harness.read("company-1", "app-1");
  assert.equal(updated!.status, "ACTIVE");
});

test("an operation removed from the Swagger disappears from the regenerated set", async (t) => {
  let trimmed = false;
  const harness = await buildHarness(() => ({
    status: 200,
    body: trimmed
      ? { openapi: "3.0.0", info: { title: "Inventory ERP", version: "1.0.0" }, paths: {} }
      : swaggerDocument()
  }));
  t.after(() => harness.stop());

  await seed(harness, anIntegration({ swaggerHash: null, lastSyncedAt: null }));

  await harness.cycle(new Date("2026-08-24T06:00:00.000Z"));
  const removedToolId = (await harness.registry.listByApplication("app-1"))[0]!.toolId;

  trimmed = true;
  await harness.cycle(new Date("2026-08-24T12:00:00.000Z"));

  assert.deepEqual(await harness.registry.listByApplication("app-1"), []);
  assert.equal(await harness.registry.getById("app-1", removedToolId), null);
});

test("a failing Swagger host marks the integration FAILED and leaves its tools and lastSyncedAt intact", async (t) => {
  let healthy = true;
  const harness = await buildHarness(() =>
    healthy ? { status: 200, body: swaggerDocument() } : { status: 503, body: { error: "unavailable" } }
  );
  t.after(() => harness.stop());

  await seed(harness, anIntegration({ swaggerHash: null, lastSyncedAt: null }));

  await harness.cycle(new Date("2026-08-24T06:00:00.000Z"));
  const healthyState = await harness.read("company-1", "app-1");
  const toolsBefore = await harness.registry.listByApplication("app-1");

  healthy = false;
  await harness.cycle(new Date("2026-08-24T12:00:00.000Z"));

  const failed = await harness.read("company-1", "app-1");
  assert.equal(failed!.status, "FAILED");
  assert.equal(failed!.lastSyncedAt, healthyState!.lastSyncedAt);
  assert.equal(failed!.swaggerHash, healthyState!.swaggerHash);

  // The previously generated tools stay usable; a sync failure must not
  // disarm the chat workflow or the report pipeline.
  assert.deepEqual(await harness.registry.listByApplication("app-1"), toolsBefore);
});

test("a FAILED integration is re-scanned on the next cycle and restored to ACTIVE when the host recovers", async (t) => {
  let healthy = false;
  const harness = await buildHarness(() =>
    healthy ? { status: 200, body: swaggerDocument() } : { status: 503, body: { error: "unavailable" } }
  );
  t.after(() => harness.stop());

  await seed(harness, anIntegration({ swaggerHash: null, lastSyncedAt: null }));

  await harness.cycle(new Date("2026-08-24T06:00:00.000Z"));
  assert.equal((await harness.read("company-1", "app-1"))!.status, "FAILED");

  healthy = true;
  await harness.cycle(new Date("2026-08-24T12:00:00.000Z"));

  const recovered = await harness.read("company-1", "app-1");
  assert.equal(recovered!.status, "ACTIVE");
  assert.equal(typeof recovered!.lastSyncedAt, "string");
  assert.equal((await harness.registry.listByApplication("app-1")).length, 1);
});

test("INACTIVE and PENDING integrations are never scanned or fetched", async (t) => {
  const harness = await buildHarness(() => ({ status: 200, body: swaggerDocument() }));
  t.after(() => harness.stop());

  await seed(harness, anIntegration({ integrationId: "app-inactive", status: "INACTIVE", swaggerHash: null }));
  await seed(harness, anIntegration({ integrationId: "app-pending", status: "PENDING", swaggerHash: null }));

  const result = await harness.scan(new Date("2026-08-24T06:00:00.000Z"));

  assert.equal(result.scanned, 0);
  assert.equal(result.enqueued, 0);
  assert.deepEqual(harness.queued, []);
  assert.deepEqual(harness.swaggerRequests, []);
});

test("the scan crosses tenants but every sync stays scoped to its own company", async (t) => {
  const harness = await buildHarness(() => ({ status: 200, body: swaggerDocument() }));
  t.after(() => harness.stop());

  await seed(harness, anIntegration({ companyId: "company-1", integrationId: "app-1", swaggerHash: null }));
  await seed(harness, anIntegration({ companyId: "company-2", integrationId: "app-2", swaggerHash: null }));

  await harness.cycle(new Date("2026-08-24T06:00:00.000Z"));

  assert.deepEqual(harness.queued, [
    { companyId: "company-1", integrationId: "app-1" },
    { companyId: "company-2", integrationId: "app-2" }
  ]);

  assert.equal((await harness.read("company-1", "app-1"))!.status, "ACTIVE");
  assert.equal((await harness.read("company-2", "app-2"))!.status, "ACTIVE");

  // Cross-tenant reads still return nothing, exactly as through a REST route.
  assert.equal(await harness.read("company-2", "app-1"), null);
  assert.equal(await harness.read("company-1", "app-2"), null);

  // Each application's tools live under its own registry key.
  assert.equal((await harness.registry.listByApplication("app-1")).length, 1);
  assert.equal((await harness.registry.listByApplication("app-2")).length, 1);
  assert.equal(await harness.registry.getById("app-2", (await harness.registry.listByApplication("app-1"))[0]!.toolId), null);
});

test("a repeated scan inside one cycle queues nothing new; the next cycle queues again", async (t) => {
  const harness = await buildHarness(() => ({ status: 200, body: swaggerDocument() }));
  t.after(() => harness.stop());

  await seed(harness, anIntegration({ swaggerHash: null }));

  const first = await harness.scan(new Date("2026-08-24T06:00:00.000Z"));
  const secondSameCycle = await harness.scan(new Date("2026-08-24T06:05:00.000Z"));

  assert.equal(first.enqueued, 1);
  assert.equal(secondSameCycle.enqueued, 0);
  assert.equal(secondSameCycle.duplicates, 1);
  assert.equal(harness.queued.length, 1);

  const nextCycle = await harness.scan(new Date(new Date("2026-08-24T06:00:00.000Z").getTime() + ONE_CYCLE_MS));

  assert.equal(nextCycle.enqueued, 1);
  assert.equal(harness.queued.length, 2);
});

test("the Swagger request carries no integration credentials and no user token", async (t) => {
  const harness = await buildHarness(() => ({ status: 200, body: swaggerDocument() }));
  t.after(() => harness.stop());

  await seed(
    harness,
    anIntegration({ swaggerHash: null, credentials: { bearerToken: "super-secret-integration-token" } })
  );

  await harness.cycle(new Date("2026-08-24T06:00:00.000Z"));

  assert.equal(harness.swaggerRequests.length, 1);

  // Decision G: Swagger documents are fetched unauthenticated, exactly as in M9.
  const headers = JSON.stringify(harness.swaggerRequests[0]!.headers);
  assert.ok(!headers.includes("super-secret-integration-token"));
  assert.equal(harness.swaggerRequests[0]!.headers.authorization, undefined);
});

test("credentials stay encrypted at rest throughout synchronization", async (t) => {
  const harness = await buildHarness(() => ({ status: 200, body: swaggerDocument() }));
  t.after(() => harness.stop());

  await seed(
    harness,
    anIntegration({ swaggerHash: null, credentials: { bearerToken: "super-secret-integration-token" } })
  );

  await harness.cycle(new Date("2026-08-24T06:00:00.000Z"));

  const stored = harness.firestore.documents("integrations");
  assert.equal(stored.length, 1);
  assert.ok(!JSON.stringify(stored[0]).includes("super-secret-integration-token"));

  // …and the decrypted round-trip still works after the sync rewrote the document.
  const readBack = await harness.read("company-1", "app-1");
  assert.deepEqual(readBack!.credentials, { bearerToken: "super-secret-integration-token" });
});

test("nothing about the sync ever writes tools outside the owning application's registry key", async (t) => {
  const harness = await buildHarness(() => ({ status: 200, body: swaggerDocument() }));
  t.after(() => harness.stop());

  await seed(harness, anIntegration({ companyId: "company-1", integrationId: "app-1", swaggerHash: null }));
  await seed(harness, anIntegration({ companyId: "company-2", integrationId: "app-2", swaggerHash: null }));

  await harness.cycle(new Date("2026-08-24T06:00:00.000Z"));

  assert.deepEqual(harness.redis.keys().sort(), ["tools:app-1", "tools:app-2"]);
});

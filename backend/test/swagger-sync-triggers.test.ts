import assert from "node:assert/strict";
import test from "node:test";

import { SYSTEM_ACTOR_USER_ID } from "../src/modules/activity-logs/domain/entities/activity-log.entity.js";
import type { ActivityLogRecord, ActivityLogger } from "../src/modules/activity-logs/domain/ports/activity-logger.js";
import type { GeneratedTool } from "../src/modules/integrations/domain/entities/generated-tool.entity.js";
import type { Integration } from "../src/modules/integrations/domain/entities/integration.entity.js";
import type { IntegrationRepository } from "../src/modules/integrations/domain/repository/integration.repository.js";
import type { SwaggerFetcher } from "../src/modules/integrations/domain/repository/swagger-fetcher.js";
import type { ToolCacheRepository } from "../src/modules/integrations/domain/repository/tool-cache.repository.js";
import { extractOperations, parseOpenApiDocument } from "../src/modules/integrations/domain/services/openapi-document.service.js";
import { computeSwaggerHash } from "../src/modules/integrations/domain/services/swagger-hash.service.js";
import { buildTools } from "../src/modules/integrations/domain/services/tool-generator.service.js";
import { SwaggerSyncUseCase } from "../src/modules/integrations/usecase/swagger-sync.usecase.js";
import { SwaggerToolPipeline } from "../src/modules/integrations/usecase/swagger-tool-pipeline.js";
import { INTEGRATION_NOTIFICATION_PERMISSION } from "../src/modules/notifications/domain/constants/system-notification-audience.js";
import type { SystemNotificationRecord, SystemNotifier } from "../src/modules/notifications/domain/ports/system-notifier.js";
import { anIntegration } from "./helpers/fixtures.js";

/**
 * Milestone 25 — the two nodes the Excalidraw's Swagger Change Detection flow
 * has carried as deferred since Milestone 18: "Create Activity Log" and
 * "Create Notification".
 *
 * They are deliberately different triggers on different branches, which is the
 * thing these tests exist to pin:
 *
 *  - the **activity log** belongs to the Hash Changed branch and records the
 *    regeneration, attributed to SYSTEM because the cron has no JWT;
 *  - the **notification** is the trigger table's "Integration Failed" row, so it
 *    belongs to the failure path — and only to the ACTIVE → FAILED *transition*,
 *    because FAILED is a syncable status that the scheduler re-queues every
 *    cycle (approved decision 9).
 *
 * `swagger-sync.usecase.test.ts` keeps covering the synchronization behaviour
 * itself, unchanged and with neither port wired, which is also the proof that
 * both remain optional.
 */

const document = {
  openapi: "3.0.0",
  paths: {
    "/products/low-stock": {
      get: { operationId: "getLowStockProducts", summary: "Returns all products below minimum stock", parameters: [] }
    }
  }
};

const changedDocument = {
  openapi: "3.0.0",
  paths: {
    ...document.paths,
    "/orders": { get: { operationId: "listOrders", summary: "Returns all orders", parameters: [] } }
  }
};

const documentHash = computeSwaggerHash({ ...document, paths: document.paths });

type Repo = IntegrationRepository & { updates: Integration[] };

const fakeRepository = (existing: Integration): Repo => {
  const repository: Repo = {
    updates: [],
    create: async () => undefined,
    update: async (integration: Integration) => {
      repository.updates.push(integration);
    },
    findById: async (companyId: string) => (existing.companyId === companyId ? existing : null),
    findByApplicationName: async () => null,
    listByCompany: async () => ({ items: [], total: 0 }),
    listSyncableAcrossCompanies: async () => []
  };

  return repository;
};

type Cache = ToolCacheRepository & { stored: Array<{ applicationId: string; tools: GeneratedTool[] }> };

/**
 * Behaves like the real `RedisToolCacheRepository`: `getTools` answers with
 * what `storeTools` wrote, and an unwritten key reads as `null`. Milestone 32's
 * recovery guard turns on exactly that distinction, so a fake that always
 * claimed to have lost its tools would send every hash-match case here down the
 * restore branch. `alreadyStored` seeds the tools an integration that has
 * synced before would already have.
 */
const fakeToolCache = (alreadyStored?: readonly GeneratedTool[]): Cache => {
  let current: GeneratedTool[] | null = alreadyStored ? [...alreadyStored] : null;

  const cache: Cache = {
    stored: [],
    storeTools: async (applicationId: string, tools: readonly GeneratedTool[]) => {
      cache.stored.push({ applicationId, tools: [...tools] });
      current = [...tools];
    },
    getTools: async () => (current === null ? null : [...current])
  };

  return cache;
};

/** The tool set a document generates, as a previous sync would have stored it. */
const toolsFor = (raw: unknown, applicationId = "app-1"): GeneratedTool[] =>
  buildTools(extractOperations(parseOpenApiDocument(raw)), applicationId);

const fetcherFor = (result: unknown): SwaggerFetcher => ({ fetch: async () => result });

const failingFetcher = (message: string): SwaggerFetcher => ({
  fetch: async () => {
    throw new Error(message);
  }
});

type Audit = ActivityLogger & { entries: ActivityLogRecord[] };

const recordingActivityLogger = (): Audit => {
  const entries: ActivityLogRecord[] = [];

  return {
    entries,
    record: async (entry: ActivityLogRecord) => {
      entries.push(entry);
    }
  };
};

type SystemNotices = SystemNotifier & { sent: SystemNotificationRecord[] };

const recordingSystemNotifier = (): SystemNotices => {
  const sent: SystemNotificationRecord[] = [];

  return {
    sent,
    notifySystem: async (record: SystemNotificationRecord) => {
      sent.push(record);
    }
  };
};

const syncWith = (
  repository: IntegrationRepository,
  fetcher: SwaggerFetcher,
  cache: ToolCacheRepository,
  audit?: ActivityLogger,
  notifier?: SystemNotifier
) => new SwaggerSyncUseCase(repository, new SwaggerToolPipeline(fetcher, cache), audit, notifier);

// --------------------------------------------------------------------------
// The scheduled sync's activity log
// --------------------------------------------------------------------------

test("a regenerated sync records a SYSTEM-attributed activity log", async () => {
  const integration = anIntegration({ swaggerHash: "stale-hash", applicationName: "Inventory ERP" });
  const audit = recordingActivityLogger();

  await syncWith(fakeRepository(integration), fetcherFor(changedDocument), fakeToolCache(), audit).execute(
    integration.companyId,
    integration.integrationId
  );

  assert.equal(audit.entries.length, 1);
  assert.deepEqual(audit.entries[0], {
    companyId: integration.companyId,
    userId: SYSTEM_ACTOR_USER_ID,
    action: "GENERATE",
    resource: "TOOL",
    resourceId: integration.integrationId,
    metadata: {
      applicationName: "Inventory ERP",
      toolCount: 2,
      status: "ACTIVE",
      trigger: "SWAGGER_SYNC"
    }
  });
});

test("the activity log carries no Swagger URL, base URL, credentials or tool endpoints", async () => {
  const integration = anIntegration({ swaggerHash: "stale-hash" });
  const audit = recordingActivityLogger();

  await syncWith(fakeRepository(integration), fetcherFor(changedDocument), fakeToolCache(), audit).execute(
    integration.companyId,
    integration.integrationId
  );

  const serialized = JSON.stringify(audit.entries[0]);
  assert.doesNotMatch(serialized, /https?:\/\//);
  assert.doesNotMatch(serialized, /inventory\.example\.com|swagger\.json/);
  assert.doesNotMatch(serialized, /super-secret-integration-token/);
  assert.doesNotMatch(serialized, /low-stock|orders/);
});

test("an unchanged sync logs nothing, because nothing changed", async () => {
  // The Excalidraw's Hash Same branch is "Update lastSyncedAt → Stop" and has no
  // Create Activity Log node. Inventing one would add a row per integration to
  // every company's audit trail every six hours, forever.
  const integration = anIntegration({ swaggerHash: documentHash });
  const audit = recordingActivityLogger();

  await syncWith(fakeRepository(integration), fetcherFor(document), fakeToolCache(toolsFor(document)), audit).execute(
    integration.companyId,
    integration.integrationId
  );

  assert.deepEqual(audit.entries, []);
});

test("a skipped sync logs nothing and notifies nobody", async () => {
  const integration = anIntegration({ status: "INACTIVE" });
  const audit = recordingActivityLogger();
  const notices = recordingSystemNotifier();

  await syncWith(fakeRepository(integration), fetcherFor(document), fakeToolCache(), audit, notices).execute(
    integration.companyId,
    integration.integrationId
  );

  assert.deepEqual(audit.entries, []);
  assert.deepEqual(notices.sent, []);
});

test("a failed sync writes no activity log, so FAILURE stays unassigned as it was", async () => {
  const integration = anIntegration({ status: "ACTIVE" });
  const audit = recordingActivityLogger();

  await assert.rejects(
    syncWith(fakeRepository(integration), failingFetcher("unreachable"), fakeToolCache(), audit).execute(
      integration.companyId,
      integration.integrationId
    )
  );

  assert.deepEqual(audit.entries, []);
});

// --------------------------------------------------------------------------
// The "Integration Failed" notification
// --------------------------------------------------------------------------

test("an ACTIVE integration that fails to sync notifies the integration audience", async () => {
  const integration = anIntegration({ status: "ACTIVE", applicationName: "Inventory ERP" });
  const notices = recordingSystemNotifier();

  await assert.rejects(
    syncWith(
      fakeRepository(integration),
      failingFetcher("swagger host unreachable"),
      fakeToolCache(),
      undefined,
      notices
    ).execute(integration.companyId, integration.integrationId)
  );

  assert.equal(notices.sent.length, 1);
  assert.equal(notices.sent[0].companyId, integration.companyId);
  assert.equal(notices.sent[0].permission, INTEGRATION_NOTIFICATION_PERMISSION);
  assert.equal(notices.sent[0].type, "FAILURE");
  assert.match(notices.sent[0].message, /Inventory ERP/);
  assert.match(notices.sent[0].message, /requires attention/);
});

test("the failure notification leaks no URL, credential or underlying error text", async () => {
  const integration = anIntegration({ status: "ACTIVE" });
  const notices = recordingSystemNotifier();

  await assert.rejects(
    syncWith(
      fakeRepository(integration),
      failingFetcher("401 from https://inventory.example.com/swagger.json using token abc123"),
      fakeToolCache(),
      undefined,
      notices
    ).execute(integration.companyId, integration.integrationId)
  );

  assert.doesNotMatch(notices.sent[0].message, /http|token|abc123|401/i);
});

test("an integration already FAILED does not notify again on the next retry", async () => {
  const integration = anIntegration({ status: "FAILED" });
  const notices = recordingSystemNotifier();

  await assert.rejects(
    syncWith(fakeRepository(integration), failingFetcher("still unreachable"), fakeToolCache(), undefined, notices).execute(
      integration.companyId,
      integration.integrationId
    )
  );

  assert.deepEqual(notices.sent, [], "FAILED is a syncable status, so this path runs every cycle");
});

test("a persistently broken integration notifies exactly once across many cycles", async () => {
  const notices = recordingSystemNotifier();
  let current = anIntegration({ status: "ACTIVE" });

  // Each iteration is one scheduler cycle: the sync runs against whatever status
  // the previous cycle persisted, which after the first failure is FAILED.
  for (let cycle = 0; cycle < 5; cycle += 1) {
    const repository = fakeRepository(current);

    await assert.rejects(
      syncWith(repository, failingFetcher("still unreachable"), fakeToolCache(), undefined, notices).execute(
        current.companyId,
        current.integrationId
      )
    );

    current = repository.updates.at(-1) ?? current;
    assert.equal(current.status, "FAILED");
  }

  assert.equal(notices.sent.length, 1, "one unreachable Swagger URL must not notify on every cycle");
});

test("a recovery re-arms the transition, so the next genuine failure is announced again", async () => {
  const notices = recordingSystemNotifier();

  // FAILED → ACTIVE through a successful sync. A recovery is not in the frozen
  // trigger table, so it announces nothing itself.
  const recoveredFrom = anIntegration({ status: "FAILED", swaggerHash: documentHash });
  const recoveryRepository = fakeRepository(recoveredFrom);

  const recovered = await syncWith(
    recoveryRepository,
    fetcherFor(document),
    // Its tools are still in Redis; only the Swagger *host* had been failing.
    fakeToolCache(toolsFor(document)),
    undefined,
    notices
  ).execute(recoveredFrom.companyId, recoveredFrom.integrationId);

  assert.equal(recovered.status, "UNCHANGED");
  assert.equal(recoveryRepository.updates.at(-1)?.status, "ACTIVE");
  assert.deepEqual(notices.sent, []);

  // ACTIVE → FAILED again: announced, because the edge is available once more.
  const brokenAgain = recoveryRepository.updates.at(-1)!;

  await assert.rejects(
    syncWith(fakeRepository(brokenAgain), failingFetcher("unreachable again"), fakeToolCache(), undefined, notices).execute(
      brokenAgain.companyId,
      brokenAgain.integrationId
    )
  );

  assert.equal(notices.sent.length, 1);
});

test("the failure is announced even when the FAILED marker could not be written", async () => {
  const integration = anIntegration({ status: "ACTIVE" });
  const repository = fakeRepository(integration);
  repository.update = async () => {
    throw new Error("firestore unavailable");
  };
  const notices = recordingSystemNotifier();

  await assert.rejects(
    syncWith(repository, failingFetcher("connect ECONNREFUSED"), fakeToolCache(), undefined, notices).execute(
      integration.companyId,
      integration.integrationId
    ),
    // The original failure still propagates, never the marker's.
    /ECONNREFUSED/
  );

  assert.equal(notices.sent.length, 1, "the integration really did fail; the owner needs to know");
});

test("a tool-storage failure notifies too, since it also marks the integration FAILED", async () => {
  const integration = anIntegration({ status: "ACTIVE", swaggerHash: "stale-hash" });
  const cache = fakeToolCache();
  cache.storeTools = async () => {
    throw new Error("redis unavailable");
  };
  const notices = recordingSystemNotifier();

  await assert.rejects(
    syncWith(fakeRepository(integration), fetcherFor(changedDocument), cache, undefined, notices).execute(
      integration.companyId,
      integration.integrationId
    )
  );

  assert.equal(notices.sent.length, 1);
});

test("a successful regeneration notifies nobody", async () => {
  // Milestone 25 implements the two approved notification triggers and no
  // third: the trigger table has no "tools regenerated by the cron" row, and
  // "Tools Generated" is explicitly addressed to the acting JWT user.
  const integration = anIntegration({ swaggerHash: "stale-hash" });
  const notices = recordingSystemNotifier();

  const result = await syncWith(
    fakeRepository(integration),
    fetcherFor(changedDocument),
    fakeToolCache(),
    undefined,
    notices
  ).execute(integration.companyId, integration.integrationId);

  assert.equal(result.status, "REGENERATED");
  assert.deepEqual(notices.sent, []);
});

test("another company's integration neither logs nor notifies", async () => {
  const integration = anIntegration({ status: "ACTIVE" });
  const audit = recordingActivityLogger();
  const notices = recordingSystemNotifier();

  await assert.rejects(
    syncWith(fakeRepository(integration), fetcherFor(document), fakeToolCache(), audit, notices).execute(
      "another-company",
      integration.integrationId
    ),
    /Integration not found/
  );

  assert.deepEqual(audit.entries, []);
  assert.deepEqual(notices.sent, []);
});

test("a sync wired without an audit or a notifier behaves exactly as it did before", async () => {
  const integration = anIntegration({ swaggerHash: "stale-hash" });
  const cache = fakeToolCache();

  const result = await syncWith(fakeRepository(integration), fetcherFor(changedDocument), cache).execute(
    integration.companyId,
    integration.integrationId
  );

  assert.equal(result.status, "REGENERATED");
  assert.equal(cache.stored.length, 1);
});

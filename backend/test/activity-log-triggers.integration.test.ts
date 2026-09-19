import assert from "node:assert/strict";
import test from "node:test";

import { HttpSwaggerFetcher } from "../src/infrastructure/api-client/http-swagger-fetcher.js";
import { AesGcmCredentialsCipher } from "../src/infrastructure/crypto/credentials-cipher.js";
import { FirestoreActivityLogRepository } from "../src/infrastructure/firestore/repository/activity-log.repository.js";
import { FirestoreIntegrationRepository } from "../src/infrastructure/firestore/repository/integration.repository.js";
import { FirestoreReportSettingsRepository } from "../src/infrastructure/firestore/repository/report-settings.repository.js";
import { RedisToolCacheRepository } from "../src/infrastructure/redis/tool-cache.repository.js";
import type {
  ActivityAction,
  ActivityLog,
  ActivityResource
} from "../src/modules/activity-logs/domain/entities/activity-log.entity.js";
import type { ActivityLogRepository } from "../src/modules/activity-logs/domain/repository/activity-log.repository.js";
import { GetActivityLogUseCase } from "../src/modules/activity-logs/usecase/get-activity-log.usecase.js";
import { ListActivityLogsUseCase } from "../src/modules/activity-logs/usecase/list-activity-logs.usecase.js";
import { RecordActivityUseCase } from "../src/modules/activity-logs/usecase/record-activity.usecase.js";
import { ActivateIntegrationUseCase } from "../src/modules/integrations/usecase/activate-integration.usecase.js";
import { CreateIntegrationUseCase } from "../src/modules/integrations/usecase/create-integration.usecase.js";
import { DeactivateIntegrationUseCase } from "../src/modules/integrations/usecase/deactivate-integration.usecase.js";
import { GenerateToolsUseCase } from "../src/modules/integrations/usecase/generate-tools.usecase.js";
import { UpdateIntegrationUseCase } from "../src/modules/integrations/usecase/update-integration.usecase.js";
import { UpdateReportSettingsUseCase } from "../src/modules/report-settings/usecase/update-report-settings.usecase.js";
import { reportSettings, testEncryptionKey } from "./helpers/fixtures.js";
import { FakeFirestore } from "./helpers/firestore.js";
import { CustomerApi } from "./helpers/http.js";
import { FakeRedis } from "./helpers/redis.js";
import { buildReportStack } from "./helpers/report-stack.js";
import { loopbackRequester } from "./helpers/loopback-requester.js";

/**
 * Milestone 20 — proof that the six approved triggers actually emit activity
 * logs when the *real* business flows run, and that a failing audit write can
 * never take a business operation down with it.
 *
 * Every use case, repository and adapter here is the real one, over the shared
 * in-memory Firestore/Redis fakes and a real local HTTP server — the same
 * convention as the Milestone 17/18/19 integration suites. Nothing asserts on a
 * mock of the logger where the real recorder would do: the logs are read back
 * through the real `ListActivityLogsUseCase` and `GetActivityLogUseCase`, which
 * is the write→read boundary nothing else covers.
 */

const swaggerDocument = {
  openapi: "3.0.0",
  info: { title: "Inventory ERP", version: "1.0.0" },
  paths: {
    "/products/low-stock": {
      get: { operationId: "getLowStockProducts", summary: "Returns all products below minimum stock", parameters: [] }
    },
    "/sales/trend": { get: { operationId: "getSalesTrend", summary: "Returns the sales trend", parameters: [] } }
  }
};

type Harness = {
  firestore: FakeFirestore;
  integrations: FirestoreIntegrationRepository;
  reportSettingsRepository: FirestoreReportSettingsRepository;
  activityLogs: ActivityLogRepository;
  logger: RecordActivityUseCase;
  list: ListActivityLogsUseCase;
  get: GetActivityLogUseCase;
  /** Every log this company has, newest first. */
  logsFor: (companyId: string) => Promise<ActivityLog[]>;
};

const buildHarness = (activityLogRepository?: ActivityLogRepository): Harness => {
  const firestore = new FakeFirestore();
  const activityLogs = activityLogRepository ?? new FirestoreActivityLogRepository(firestore);
  const logger = new RecordActivityUseCase(activityLogs);
  const list = new ListActivityLogsUseCase(activityLogs);

  return {
    firestore,
    integrations: new FirestoreIntegrationRepository(firestore, new AesGcmCredentialsCipher(testEncryptionKey)),
    reportSettingsRepository: new FirestoreReportSettingsRepository(firestore),
    activityLogs,
    logger,
    list,
    get: new GetActivityLogUseCase(activityLogs),
    logsFor: async (companyId) => (await list.execute({ companyId, page: 1, limit: 100 })).items
  };
};

const createIntegrationInput = (overrides: Record<string, unknown> = {}) => ({
  companyId: "company-1",
  userId: "usr_001",
  applicationName: "Inventory ERP",
  applicationType: "INVENTORY" as const,
  baseApiUrl: "https://inventory.example.com/api",
  swaggerUrl: "https://inventory.example.com/swagger.json",
  authenticationType: "BEARER" as const,
  credentials: { bearerToken: "super-secret-integration-token" },
  injectSettings: false,
  settingsPath: null,
  ...overrides
});

/**
 * The log for one action and resource, rather than whichever log sorted first.
 *
 * **Why this exists rather than `const [log] = logs`.** `logsFor` returns newest
 * first, but `createdAt` is an ISO string with *millisecond* precision while
 * `activityLogId` is a random UUIDv4 — and `activityLogId` is the document id,
 * which Firestore appends as the implicit final sort key. Two logs written
 * inside the same millisecond are therefore separated by a coin toss, so reading
 * index 0 asserts on whichever one won it.
 *
 * That is not hypothetical here: the create-then-update flow below writes both
 * logs with no I/O between them, and measured over 500 iterations the two share
 * a millisecond 416 times and put CREATE first 198 times. A cold single run
 * usually separates them, which is why the suite has been passing — the race was
 * latent and machine-speed dependent, exactly the shape that turns into an
 * intermittent red CI job.
 *
 * **Test-only.** The production ordering is unchanged and deliberately so: the
 * `__name__` tie-break is what stops pagination showing or skipping a document
 * twice, and the eight Milestone 23 composite indexes serve `createdAt`. A test
 * wanting one specific log should name it, which is what this does.
 */
const logOf = (logs: ActivityLog[], action: ActivityAction, resource: ActivityResource): ActivityLog | undefined =>
  logs.find((entry) => entry.action === action && entry.resource === resource);

/* ------------------------------------------------- trigger: integration created */

test("Integration Created writes an activity log readable through the real read APIs", async () => {
  const harness = buildHarness();
  const useCase = new CreateIntegrationUseCase(harness.integrations, harness.logger);

  const integration = await useCase.execute(createIntegrationInput());

  const logs = await harness.logsFor("company-1");
  assert.equal(logs.length, 1, "the create flow emits exactly one activity log");

  const log = logOf(logs, "CREATE", "INTEGRATION");
  assert.ok(log, "the create flow must emit an activity log");
  assert.equal(log.resourceId, integration.integrationId);
  assert.equal(log.userId, "usr_001");
  assert.equal(log.companyId, "company-1");
  assert.equal(log.status, "SUCCESS");
  assert.deepEqual(log.metadata, {
    applicationName: "Inventory ERP",
    applicationType: "INVENTORY",
    status: "PENDING"
  });

  // The same document resolves through the single-resource read API.
  assert.deepEqual(await harness.get.execute("company-1", log.activityLogId), log);
});

test("a create that fails its business rule writes no activity log", async () => {
  const harness = buildHarness();
  const useCase = new CreateIntegrationUseCase(harness.integrations, harness.logger);

  await useCase.execute(createIntegrationInput());
  await assert.rejects(() => useCase.execute(createIntegrationInput()), /already exists/);

  // Exactly one log: the duplicate was rejected before any write, so the audit
  // trail records what happened rather than what was attempted.
  assert.equal((await harness.logsFor("company-1")).length, 1);
});

/* ------------------------------------------------- trigger: integration updated */

test("Integration Updated records the changed field names but never their values", async () => {
  const harness = buildHarness();
  const created = await new CreateIntegrationUseCase(harness.integrations, harness.logger).execute(createIntegrationInput());

  await new UpdateIntegrationUseCase(harness.integrations, harness.logger).execute({
    companyId: "company-1",
    userId: "usr_002",
    integrationId: created.integrationId,
    applicationName: "Inventory ERP v2",
    authenticationType: "BEARER",
    credentials: { bearerToken: "rotated-secret-token" }
  });

  // Two logs: the create above and the update. They are written with no I/O
  // between them, so they routinely share a millisecond and the newest-first
  // order between them is arbitrary — the update is addressed by name.
  const logs = await harness.logsFor("company-1");
  assert.equal(logs.length, 2);

  const log = logOf(logs, "UPDATE", "INTEGRATION");
  assert.ok(log, "the update flow must emit an activity log");
  assert.equal(log.userId, "usr_002");
  assert.deepEqual(log.metadata.updatedFields, ["applicationName", "authenticationType", "credentials"]);

  // A credential rotation is auditable; the credential itself is not recorded.
  const serialized = JSON.stringify(harness.firestore.documents("activity_logs"));
  assert.doesNotMatch(serialized, /rotated-secret-token/);
});

/* ------------------------------- trigger: integration activated / deactivated */

test("Integration Activated and Deactivated each record their own action and the status they replaced", async () => {
  const harness = buildHarness();
  const created = await new CreateIntegrationUseCase(harness.integrations, harness.logger).execute(createIntegrationInput());

  await new ActivateIntegrationUseCase(harness.integrations, harness.logger).execute(
    "company-1",
    created.integrationId,
    "usr_001"
  );
  await new DeactivateIntegrationUseCase(harness.integrations, harness.logger).execute(
    "company-1",
    created.integrationId,
    "usr_003"
  );

  const logs = await harness.logsFor("company-1");
  const deactivate = logOf(logs, "DEACTIVATE", "INTEGRATION");
  const activate = logOf(logs, "ACTIVATE", "INTEGRATION");

  assert.ok(activate && deactivate);
  assert.equal(activate.metadata.previousStatus, "PENDING");
  assert.equal(activate.metadata.status, "ACTIVE");
  assert.equal(deactivate.metadata.previousStatus, "ACTIVE");
  assert.equal(deactivate.metadata.status, "INACTIVE");
  assert.equal(deactivate.userId, "usr_003");
});

/* ------------------------------------------------------ trigger: tools generated */

test("Tools Generated records the tool count against the real Swagger pipeline", async () => {
  const harness = buildHarness();
  const swaggerHost = new CustomerApi(() => ({ status: 200, body: swaggerDocument }));
  await swaggerHost.start();

  try {
    const created = await new CreateIntegrationUseCase(harness.integrations, harness.logger).execute(
      createIntegrationInput({ swaggerUrl: `${swaggerHost.baseUrl}/swagger.json` })
    );

    const result = await new GenerateToolsUseCase(
      harness.integrations,
      new HttpSwaggerFetcher(loopbackRequester),
      new RedisToolCacheRepository(new FakeRedis()),
      harness.logger
    ).execute("company-1", created.integrationId, "usr_001");

    assert.equal(result.tools.length, 2);

    // The create above logged too, and although a Swagger fetch separates the
    // two writes here, nothing in the flow guarantees they land in different
    // milliseconds.
    const logs = await harness.logsFor("company-1");
    assert.equal(logs.length, 2);

    const log = logOf(logs, "GENERATE", "TOOL");
    assert.ok(log, "generating tools must emit an activity log");
    assert.equal(log.resourceId, created.integrationId);
    assert.equal(log.metadata.toolCount, 2);
    assert.equal(log.metadata.status, "ACTIVE");

    // The tools themselves describe the customer's API surface and must not be
    // copied into the audit document.
    const serialized = JSON.stringify(harness.firestore.documents("activity_logs"));
    assert.doesNotMatch(serialized, /products\/low-stock/);
  } finally {
    await swaggerHost.stop();
  }
});

/* ----------------------------------------------- trigger: report settings updated */

test("Report Settings Updated records the changed fields and the resulting isEnabled", async () => {
  const harness = buildHarness();
  await harness.reportSettingsRepository.create(reportSettings());

  await new UpdateReportSettingsUseCase(harness.reportSettingsRepository, harness.logger).execute({
    companyId: "company-1",
    userId: "usr_001",
    reportSettingId: "rs-1",
    isEnabled: false,
    reportTime: "18:30"
  });

  const logs = await harness.logsFor("company-1");
  assert.equal(logs.length, 1);

  const log = logOf(logs, "UPDATE", "REPORT_SETTINGS");
  assert.ok(log, "updating report settings must emit an activity log");
  assert.equal(log.resourceId, "rs-1");
  assert.equal(log.metadata.isEnabled, false);
  assert.equal(log.metadata.applicationId, "app-1");
  assert.deepEqual(log.metadata.updatedFields, ["isEnabled", "reportTime"]);
});

/* ---------------------------------------------------- trigger: report generated */

test("Report Generated is attributed to SYSTEM and records which sections were produced", async () => {
  const harness = buildHarness();
  const stack = await buildReportStack({ activityLogger: harness.logger });

  try {
    const result = await stack.generateReport.execute({ companyId: "company-1", applicationId: "app-1", date: "2026-08-08" });
    assert.equal(result.status, "GENERATED");

    const logs = await harness.logsFor("company-1");
    assert.equal(logs.length, 1);

    const log = logOf(logs, "GENERATE", "REPORT");
    assert.ok(log, "generating a report must emit an activity log");
    // Scheduler-driven: there is no user, so attribution is the reserved value
    // rather than an invented or blank userId.
    assert.equal(log.userId, "SYSTEM");
    // Milestone 27: the entry declares `resource: "REPORT"`, so its resourceId
    // is the report's own id — deterministic, and directly resolvable through
    // GET /api/reports/:reportId. Before Collection 10 existed there was no
    // report to point at and the analytics snapshot stood in for one; that id
    // is still recorded, in metadata, so nothing that used to be captured is
    // lost. The action and resource vocabularies are unchanged.
    assert.equal(log.resourceId, result.status === "GENERATED" ? result.report.reportId : "");
    assert.equal(log.resourceId, "report:rs-1:2026-08-08");
    assert.equal(log.metadata.analyticsId, result.status === "GENERATED" ? result.analytics.analyticsId : "");
    assert.equal(log.metadata.reportDate, "2026-08-08");
    assert.equal(log.metadata.applicationId, "app-1");
    assert.deepEqual(log.metadata.availableSections, [
      "salesTrend",
      "categoryWiseSales",
      "topProducts",
      "lowStockProducts"
    ]);

    // Business data belongs in the PDF and the analytics snapshot, not the audit trail.
    const serialized = JSON.stringify(harness.firestore.documents("activity_logs"));
    assert.doesNotMatch(serialized, /Sprocket/);
  } finally {
    await stack.customerApi.stop();
  }
});

test("a report skipped because reporting is disabled is not recorded as activity", async () => {
  const harness = buildHarness();
  const stack = await buildReportStack({ settings: { isEnabled: false }, activityLogger: harness.logger });

  try {
    const result = await stack.generateReport.execute({ companyId: "company-1", applicationId: "app-1", date: "2026-08-08" });

    assert.equal(result.status, "SKIPPED");
    assert.deepEqual(await harness.logsFor("company-1"), []);
  } finally {
    await stack.customerApi.stop();
  }
});

/* -------------------------------------------------------- failure isolation (D5) */

const failingActivityLogs = (): ActivityLogRepository => ({
  save: async () => {
    throw new Error("Firestore unavailable");
  },
  findById: async () => null,
  listByCompany: async () => ({ items: [], total: 0 })
});

test("a failing activity-log write never fails the originating business operation", async () => {
  const harness = buildHarness(failingActivityLogs());
  const originalError = console.error;
  console.error = () => undefined;

  try {
    const created = await new CreateIntegrationUseCase(harness.integrations, harness.logger).execute(createIntegrationInput());
    assert.equal(created.status, "PENDING");

    const updated = await new UpdateIntegrationUseCase(harness.integrations, harness.logger).execute({
      companyId: "company-1",
      userId: "usr_001",
      integrationId: created.integrationId,
      applicationName: "Inventory ERP v2"
    });
    assert.equal(updated.applicationName, "Inventory ERP v2");

    const activated = await new ActivateIntegrationUseCase(harness.integrations, harness.logger).execute(
      "company-1",
      created.integrationId,
      "usr_001"
    );
    assert.equal(activated.status, "ACTIVE");

    const deactivated = await new DeactivateIntegrationUseCase(harness.integrations, harness.logger).execute(
      "company-1",
      created.integrationId,
      "usr_001"
    );
    assert.equal(deactivated.status, "INACTIVE");
  } finally {
    console.error = originalError;
  }
});

test("the business write is still persisted when the audit write fails — no rollback", async () => {
  const harness = buildHarness(failingActivityLogs());
  const originalError = console.error;
  console.error = () => undefined;

  try {
    const created = await new CreateIntegrationUseCase(harness.integrations, harness.logger).execute(createIntegrationInput());

    // The integration is genuinely in Firestore, so the failed audit write did
    // not undo it and did not leave the two stores disagreeing.
    const stored = await harness.integrations.findById("company-1", created.integrationId);
    assert.equal(stored?.applicationName, "Inventory ERP");
    assert.equal(harness.firestore.count("activity_logs"), 0);
  } finally {
    console.error = originalError;
  }
});

test("report generation still returns its PDF when the audit write fails", async () => {
  const harness = buildHarness(failingActivityLogs());
  const stack = await buildReportStack({ activityLogger: harness.logger });
  const originalError = console.error;
  console.error = () => undefined;

  try {
    const result = await stack.generateReport.execute({ companyId: "company-1", applicationId: "app-1", date: "2026-08-08" });

    assert.equal(result.status, "GENERATED");
    assert.ok(result.status === "GENERATED" && result.pdf.length > 0);
  } finally {
    console.error = originalError;
    await stack.customerApi.stop();
  }
});

/* ------------------------------------------------------------ read-side scoping */

test("one tenant's activity is never visible to another, and filters compose over real logs", async () => {
  const harness = buildHarness();
  const create = new CreateIntegrationUseCase(harness.integrations, harness.logger);
  const activate = new ActivateIntegrationUseCase(harness.integrations, harness.logger);

  const first = await create.execute(createIntegrationInput());
  await create.execute(createIntegrationInput({ companyId: "company-2", userId: "usr_009", applicationName: "Other ERP" }));
  await activate.execute("company-1", first.integrationId, "usr_001");

  const companyOne = await harness.logsFor("company-1");
  const companyTwo = await harness.logsFor("company-2");

  assert.equal(companyOne.length, 2);
  assert.equal(companyTwo.length, 1);
  assert.equal(companyTwo[0]?.userId, "usr_009");
  assert.ok(companyOne.every((log) => log.companyId === "company-1"));

  // company-2's log exists but is unreachable through company-1's read path.
  assert.equal(await harness.activityLogs.findById("company-1", companyTwo[0]!.activityLogId), null);

  const filtered = await harness.list.execute({
    companyId: "company-1",
    action: "ACTIVATE",
    resource: "INTEGRATION",
    userId: "usr_001",
    page: 1,
    limit: 20
  });

  assert.equal(filtered.total, 1);
  assert.equal(filtered.items[0]?.action, "ACTIVATE");
});

test("activity logs land in their own collection and leave the business collections untouched", async () => {
  const harness = buildHarness();

  await new CreateIntegrationUseCase(harness.integrations, harness.logger).execute(createIntegrationInput());

  assert.equal(harness.firestore.count("activity_logs"), 1);
  assert.equal(harness.firestore.count("integrations"), 1);
  assert.equal(harness.firestore.count("conversations"), 0);
  assert.equal(harness.firestore.count("messages"), 0);
});

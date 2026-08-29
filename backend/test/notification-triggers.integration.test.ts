import assert from "node:assert/strict";
import test from "node:test";

import { HttpSwaggerFetcher } from "../src/infrastructure/api-client/http-swagger-fetcher.js";
import { AesGcmCredentialsCipher } from "../src/infrastructure/crypto/credentials-cipher.js";
import { FirestoreActivityLogRepository } from "../src/infrastructure/firestore/repository/activity-log.repository.js";
import { FirestoreIntegrationRepository } from "../src/infrastructure/firestore/repository/integration.repository.js";
import { FirestoreNotificationRepository } from "../src/infrastructure/firestore/repository/notification.repository.js";
import { RedisToolCacheRepository } from "../src/infrastructure/redis/tool-cache.repository.js";
import { RecordActivityUseCase } from "../src/modules/activity-logs/usecase/record-activity.usecase.js";
import { CreateIntegrationUseCase } from "../src/modules/integrations/usecase/create-integration.usecase.js";
import { GenerateToolsUseCase } from "../src/modules/integrations/usecase/generate-tools.usecase.js";
import type { Notification } from "../src/modules/notifications/domain/entities/notification.entity.js";
import type { NotificationRepository } from "../src/modules/notifications/domain/repository/notification.repository.js";
import { CreateNotificationUseCase } from "../src/modules/notifications/usecase/create-notification.usecase.js";
import { DeleteAllNotificationsUseCase } from "../src/modules/notifications/usecase/delete-all-notifications.usecase.js";
import { DeleteNotificationUseCase } from "../src/modules/notifications/usecase/delete-notification.usecase.js";
import { GetNotificationUseCase } from "../src/modules/notifications/usecase/get-notification.usecase.js";
import { ListNotificationsUseCase } from "../src/modules/notifications/usecase/list-notifications.usecase.js";
import { MarkAllNotificationsReadUseCase } from "../src/modules/notifications/usecase/mark-all-notifications-read.usecase.js";
import { MarkNotificationReadUseCase } from "../src/modules/notifications/usecase/mark-notification-read.usecase.js";
import { testEncryptionKey } from "./helpers/fixtures.js";
import { FakeFirestore } from "./helpers/firestore.js";
import { CustomerApi } from "./helpers/http.js";
import { FakeRedis } from "./helpers/redis.js";
import { loopbackRequester } from "./helpers/loopback-requester.js";

/**
 * Milestone 21 — proof that the two approved triggers (decision D1) actually
 * create notifications when the *real* business flows run, that a failing
 * notification write can never take a business operation down with it, and that
 * the six REST use cases read and mutate exactly the notifications they should.
 *
 * Every use case, repository and adapter here is the real one, over the shared
 * in-memory Firestore/Redis fakes and a real local HTTP server — the same
 * convention as the Milestone 17/18/19/20 integration suites. Nothing asserts on
 * a mock of the notifier where the real one would do: notifications are read
 * back through the real read use cases, which is the write→read boundary
 * nothing else covers.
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
  notifications: NotificationRepository;
  notifier: CreateNotificationUseCase;
  activityLogger: RecordActivityUseCase;
  get: GetNotificationUseCase;
  list: ListNotificationsUseCase;
  markRead: MarkNotificationReadUseCase;
  markAllRead: MarkAllNotificationsReadUseCase;
  remove: DeleteNotificationUseCase;
  removeAll: DeleteAllNotificationsUseCase;
  /** Every notification a user has, newest first. */
  notificationsFor: (companyId: string, userId: string) => Promise<Notification[]>;
};

const buildHarness = (notificationRepository?: NotificationRepository): Harness => {
  const firestore = new FakeFirestore();
  const notifications = notificationRepository ?? new FirestoreNotificationRepository(firestore);
  const get = new GetNotificationUseCase(notifications);
  const list = new ListNotificationsUseCase(notifications);

  return {
    firestore,
    integrations: new FirestoreIntegrationRepository(firestore, new AesGcmCredentialsCipher(testEncryptionKey)),
    notifications,
    notifier: new CreateNotificationUseCase(notifications),
    activityLogger: new RecordActivityUseCase(new FirestoreActivityLogRepository(firestore)),
    get,
    list,
    markRead: new MarkNotificationReadUseCase(get, notifications),
    markAllRead: new MarkAllNotificationsReadUseCase(notifications),
    remove: new DeleteNotificationUseCase(get, notifications),
    removeAll: new DeleteAllNotificationsUseCase(notifications),
    notificationsFor: async (companyId, userId) =>
      (await list.execute({ owner: { companyId, userId }, page: 1, limit: 100 })).items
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

/* --------------------------------------------- trigger: integration created */

test("Integration Created notifies the acting user, readable through the real read APIs", async () => {
  const harness = buildHarness();
  const useCase = new CreateIntegrationUseCase(harness.integrations, harness.activityLogger, harness.notifier);

  await useCase.execute(createIntegrationInput());

  const [notification] = await harness.notificationsFor("company-1", "usr_001");
  assert.ok(notification, "the create flow must emit a notification");
  assert.equal(notification.companyId, "company-1");
  // Decision D1: the recipient is the real authenticated user, never SYSTEM.
  assert.equal(notification.userId, "usr_001");
  assert.notEqual(notification.userId, "SYSTEM");
  assert.equal(notification.type, "SUCCESS");
  assert.equal(notification.isRead, false);
  assert.equal(notification.redirectPath, null);
  assert.equal(notification.message, 'Integration "Inventory ERP" was created successfully.');

  // The same document resolves through the single-resource read API.
  assert.deepEqual(await harness.get.execute({ companyId: "company-1", userId: "usr_001" }, notification.notificationId), notification);
});

test("the created notification is addressed to the creator, not to other users of the company", async () => {
  const harness = buildHarness();
  const useCase = new CreateIntegrationUseCase(harness.integrations, harness.activityLogger, harness.notifier);

  await useCase.execute(createIntegrationInput({ userId: "usr_007" }));

  assert.equal((await harness.notificationsFor("company-1", "usr_007")).length, 1);
  assert.equal((await harness.notificationsFor("company-1", "usr_001")).length, 0);
  // And never leaks across tenants.
  assert.equal((await harness.notificationsFor("company-2", "usr_007")).length, 0);
});

test("a create that fails its business rule produces no notification", async () => {
  const harness = buildHarness();
  const useCase = new CreateIntegrationUseCase(harness.integrations, harness.activityLogger, harness.notifier);

  await useCase.execute(createIntegrationInput());
  await assert.rejects(() => useCase.execute(createIntegrationInput()), /already exists/);

  // Exactly one: the duplicate was rejected before any write, so notifications
  // record what happened rather than what was attempted.
  assert.equal((await harness.notificationsFor("company-1", "usr_001")).length, 1);
});

test("no credential or URL reaches the notification document", async () => {
  const harness = buildHarness();

  await new CreateIntegrationUseCase(harness.integrations, harness.activityLogger, harness.notifier).execute(
    createIntegrationInput()
  );

  const serialized = JSON.stringify(harness.firestore.documents("notifications"));
  assert.doesNotMatch(serialized, /super-secret-integration-token/);
  assert.doesNotMatch(serialized, /inventory\.example\.com/);
});

/* ------------------------------------------------- trigger: tools generated */

test("Tools Generated notifies the acting user with the tool count, against the real Swagger pipeline", async () => {
  const harness = buildHarness();
  const swaggerHost = new CustomerApi(() => ({ status: 200, body: swaggerDocument }));
  await swaggerHost.start();

  try {
    const created = await new CreateIntegrationUseCase(
      harness.integrations,
      harness.activityLogger,
      harness.notifier
    ).execute(createIntegrationInput({ swaggerUrl: `${swaggerHost.baseUrl}/swagger.json` }));

    const result = await new GenerateToolsUseCase(
      harness.integrations,
      new HttpSwaggerFetcher(loopbackRequester),
      new RedisToolCacheRepository(new FakeRedis()),
      harness.activityLogger,
      harness.notifier
    ).execute("company-1", created.integrationId, "usr_002");

    assert.equal(result.tools.length, 2);

    // The generator is a different user from the creator, and each is notified
    // about their own action only.
    const [generated] = await harness.notificationsFor("company-1", "usr_002");
    assert.ok(generated);
    assert.equal(generated.type, "SUCCESS");
    assert.equal(generated.message, 'AI tools are ready for "Inventory ERP" — 2 tools were generated.');
    assert.equal((await harness.notificationsFor("company-1", "usr_001")).length, 1, "the creator keeps only their own");

    // The tools themselves describe the customer's API surface and must not be
    // copied into the notification.
    const serialized = JSON.stringify(harness.firestore.documents("notifications"));
    assert.doesNotMatch(serialized, /products\/low-stock/);
  } finally {
    await swaggerHost.stop();
  }
});

test("a failed generate-tools run produces no notification", async () => {
  const harness = buildHarness();
  const swaggerHost = new CustomerApi(() => ({ status: 500, body: { error: "down" } }));
  await swaggerHost.start();

  try {
    const created = await new CreateIntegrationUseCase(
      harness.integrations,
      harness.activityLogger,
      harness.notifier
    ).execute(createIntegrationInput({ swaggerUrl: `${swaggerHost.baseUrl}/swagger.json` }));

    await assert.rejects(() =>
      new GenerateToolsUseCase(
        harness.integrations,
        new HttpSwaggerFetcher(loopbackRequester),
        new RedisToolCacheRepository(new FakeRedis()),
        harness.activityLogger,
        harness.notifier
      ).execute("company-1", created.integrationId, "usr_001")
    );

    // Only the create notification exists; the failed generation added none.
    const notifications = await harness.notificationsFor("company-1", "usr_001");
    assert.equal(notifications.length, 1);
    assert.match(notifications[0]!.message, /was created successfully/);
  } finally {
    await swaggerHost.stop();
  }
});

/* ------------------------------------------------------- failure isolation */

test("a failing notification write leaves the business write persisted", async () => {
  // The guarantee that makes the internal port safe to call from a use case that
  // has already committed: Firestore being unavailable for notifications must
  // not roll back or fail the integration that was just created.
  const failing: NotificationRepository = {
    save: async () => {
      throw new Error("firestore unavailable");
    },
    findById: async () => null,
    listByOwner: async () => ({ items: [], total: 0, unreadCount: 0 }),
    markAllRead: async () => 0,
    deleteById: async () => false,
    deleteAll: async () => 0
  };
  const harness = buildHarness(failing);

  const errors: unknown[] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => errors.push(args);

  let integrationId: string;

  try {
    const integration = await new CreateIntegrationUseCase(
      harness.integrations,
      harness.activityLogger,
      harness.notifier
    ).execute(createIntegrationInput());

    integrationId = integration.integrationId;
  } finally {
    console.error = original;
  }

  // The integration is really in Firestore, readable through its own repository.
  assert.ok(await harness.integrations.findById("company-1", integrationId));
  assert.equal(errors.length, 1, "the failure is surfaced rather than swallowed silently");
});

/* --------------------------------------- the read/update/delete surface end to end */

test("the six REST use cases read, mark and clear exactly the caller's own notifications", async () => {
  const harness = buildHarness();
  const create = new CreateIntegrationUseCase(harness.integrations, harness.activityLogger, harness.notifier);
  const owner = { companyId: "company-1", userId: "usr_001" };
  const other = { companyId: "company-1", userId: "usr_002" };

  await create.execute(createIntegrationInput({ applicationName: "Inventory ERP" }));
  await create.execute(createIntegrationInput({ applicationName: "CRM" }));
  await create.execute(createIntegrationInput({ applicationName: "Billing", userId: "usr_002" }));

  // list — scoped to the caller, with the unread badge over their whole set
  const listed = await harness.list.execute({ owner, page: 1, limit: 10 });
  assert.equal(listed.total, 2);
  assert.equal(listed.unreadCount, 2);
  assert.equal(listed.totalPages, 1);

  // mark one read — the badge drops, the other user is untouched
  const first = listed.items[0]!;
  const read = await harness.markRead.execute(owner, first.notificationId);
  assert.equal(read.isRead, true);
  assert.equal((await harness.list.execute({ owner, page: 1, limit: 10 })).unreadCount, 1);
  assert.equal((await harness.list.execute({ owner: other, page: 1, limit: 10 })).unreadCount, 1);

  // the isRead filter separates the two halves
  assert.equal((await harness.list.execute({ owner, isRead: true, page: 1, limit: 10 })).total, 1);
  assert.equal((await harness.list.execute({ owner, isRead: false, page: 1, limit: 10 })).total, 1);

  // another user's notification is a 404 on every single-resource path
  const theirs = (await harness.list.execute({ owner: other, page: 1, limit: 10 })).items[0]!;
  await assert.rejects(() => harness.get.execute(owner, theirs.notificationId), /not found/i);
  await assert.rejects(() => harness.markRead.execute(owner, theirs.notificationId), /not found/i);
  await assert.rejects(() => harness.remove.execute(owner, theirs.notificationId), /not found/i);

  // read-all clears only the caller's remaining unread notification
  assert.deepEqual(await harness.markAllRead.execute(owner), { updatedCount: 1 });
  assert.equal((await harness.list.execute({ owner, page: 1, limit: 10 })).unreadCount, 0);
  assert.equal((await harness.list.execute({ owner: other, page: 1, limit: 10 })).unreadCount, 1);

  // delete one — hard delete, gone from every read path
  const deleted = await harness.remove.execute(owner, first.notificationId);
  assert.equal(deleted.notificationId, first.notificationId);
  await assert.rejects(() => harness.get.execute(owner, first.notificationId), /not found/i);
  assert.equal((await harness.list.execute({ owner, page: 1, limit: 10 })).total, 1);

  // clear all — only the caller's, and the other user still has theirs
  assert.deepEqual(await harness.removeAll.execute(owner), { deletedCount: 1 });
  assert.equal((await harness.list.execute({ owner, page: 1, limit: 10 })).total, 0);
  assert.equal((await harness.list.execute({ owner: other, page: 1, limit: 10 })).total, 1);
  assert.equal(harness.firestore.count("notifications"), 1, "documents are hard-deleted, not flagged");
});

test("activity logs and notifications are written to separate collections by the same flow", async () => {
  // The Excalidraw pairs "Create Activity Log → Create Notification" but they are
  // parallel mechanisms with different audiences, not one derived from the other.
  const harness = buildHarness();

  await new CreateIntegrationUseCase(harness.integrations, harness.activityLogger, harness.notifier).execute(
    createIntegrationInput()
  );

  assert.equal(harness.firestore.count("activity_logs"), 1);
  assert.equal(harness.firestore.count("notifications"), 1);
});

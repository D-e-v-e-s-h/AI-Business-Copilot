import assert from "node:assert/strict";
import test from "node:test";

import { FirestoreNotificationRecipientRepository } from "../src/infrastructure/firestore/repository/notification-recipient.repository.js";
import { FirestoreNotificationRepository } from "../src/infrastructure/firestore/repository/notification.repository.js";
import { FirestorePermissionRepository } from "../src/infrastructure/firestore/repository/permission.repository.js";
import { CachedPermissionRepository } from "../src/infrastructure/redis/permission-cache.repository.js";
import { RedisRecipientObservationThrottle } from "../src/infrastructure/redis/recipient-observation.repository.js";
import { CheckPermissionUseCase } from "../src/modules/ai-permissions/usecase/check-permission.usecase.js";
import { RecordNotificationRecipientUseCase } from "../src/modules/notification-recipients/usecase/record-notification-recipient.usecase.js";
import { ResolveNotificationRecipientsUseCase } from "../src/modules/notification-recipients/usecase/resolve-notification-recipients.usecase.js";
import {
  INTEGRATION_NOTIFICATION_PERMISSION,
  REPORT_NOTIFICATION_PERMISSION
} from "../src/modules/notifications/domain/constants/system-notification-audience.js";
import { CreateNotificationUseCase } from "../src/modules/notifications/usecase/create-notification.usecase.js";
import { DeleteNotificationUseCase } from "../src/modules/notifications/usecase/delete-notification.usecase.js";
import { GetNotificationUseCase } from "../src/modules/notifications/usecase/get-notification.usecase.js";
import { ListNotificationsUseCase } from "../src/modules/notifications/usecase/list-notifications.usecase.js";
import { MarkNotificationReadUseCase } from "../src/modules/notifications/usecase/mark-notification-read.usecase.js";
import { NotifySystemRecipientsUseCase } from "../src/modules/notifications/usecase/notify-system-recipients.usecase.js";
import { observeNotificationRecipient } from "../src/shared/middleware/observe-recipient.middleware.js";
import type { Request, Response } from "express";
import { silenceConsoleError, silenceConsoleWarn } from "./helpers/console.js";
import { FakeFirestore } from "./helpers/firestore.js";
import { FakeRedis } from "./helpers/redis.js";

/**
 * Milestone 25 — Architecture_Design.excalidraw's Recipient-Resolution Flow,
 * driven end to end with every real component over one shared in-memory
 * Firestore and Redis:
 *
 *   authenticated request → observation middleware → RecordNotificationRecipient
 *     → notification_recipients
 *   system event → ResolveNotificationRecipients → *Milestone 7's real*
 *     CheckPermissionUseCase → CachedPermissionRepository →
 *     FirestorePermissionRepository → NotifySystemRecipients → Notifier →
 *     notifications → read back through the real M21 read use cases
 *
 * Nothing here is a mock of the thing under test. The permission check in
 * particular is the untouched Milestone 7 enforcement path, which is what makes
 * "the audience follows the existing RBAC model" a fact about the system rather
 * than about a stand-in.
 */

const response = {} as Response;

/** Runs the real middleware and waits for its detached observation to settle. */
const observeRequest = async (
  middleware: ReturnType<typeof observeNotificationRecipient>,
  user: { companyId: string; userId: string; role: string }
): Promise<void> => {
  middleware({ user } as unknown as Request, response, () => undefined);

  // The observation is deliberately not awaited by the middleware; the test has
  // to be, because it asserts on what was written.
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));
};

const buildStack = () => {
  const firestore = new FakeFirestore();
  const redis = new FakeRedis();

  const recipientRepository = new FirestoreNotificationRecipientRepository(firestore);
  const notificationRepository = new FirestoreNotificationRepository(firestore);

  const observer = new RecordNotificationRecipientUseCase(
    recipientRepository,
    new RedisRecipientObservationThrottle(redis)
  );

  const permissionChecker = new CheckPermissionUseCase(
    new CachedPermissionRepository(new FirestorePermissionRepository(firestore), redis)
  );

  const resolver = new ResolveNotificationRecipientsUseCase(recipientRepository, permissionChecker);
  const notifier = new CreateNotificationUseCase(notificationRepository);
  const systemNotifier = new NotifySystemRecipientsUseCase(resolver, notifier);

  return {
    firestore,
    redis,
    middleware: observeNotificationRecipient({ observer }),
    resolver,
    systemNotifier,
    notifications: {
      list: new ListNotificationsUseCase(notificationRepository),
      get: new GetNotificationUseCase(notificationRepository),
      markRead: new MarkNotificationReadUseCase(new GetNotificationUseCase(notificationRepository), notificationRepository),
      delete: new DeleteNotificationUseCase(new GetNotificationUseCase(notificationRepository), notificationRepository)
    }
  };
};

const listFor = async (stack: ReturnType<typeof buildStack>, companyId: string, userId: string) =>
  stack.notifications.list.execute({ owner: { companyId, userId }, page: 1, limit: 50 });

/**
 * Several tests below deliberately drive the "resolved nobody" branch, which
 * warns by design. Silenced so the suite's output stays readable; the warning
 * itself is asserted where it is the subject of the test.
 */
const withoutRecipientWarnings = async (body: () => Promise<void>): Promise<void> => {
  const restore = silenceConsoleWarn();

  try {
    await body();
  } finally {
    restore();
  }
};

// --------------------------------------------------------------------------
// Observation → resolution → fan-out
// --------------------------------------------------------------------------

test("a scheduled event notifies every observed user whose role holds the permission", async () => {
  const stack = buildStack();

  // Three users of one company make authenticated requests. Nothing else in the
  // system records who they are.
  await observeRequest(stack.middleware, { companyId: "cmp_001", userId: "usr_admin", role: "Admin" });
  await observeRequest(stack.middleware, { companyId: "cmp_001", userId: "usr_manager", role: "Manager" });
  await observeRequest(stack.middleware, { companyId: "cmp_001", userId: "usr_intern", role: "Intern" });

  assert.equal(stack.firestore.count("notification_recipients"), 3);

  await stack.systemNotifier.notifySystem({
    companyId: "cmp_001",
    permission: REPORT_NOTIFICATION_PERMISSION,
    message: "The 2026-08-26 report for \"Inventory ERP\" has been generated."
  });

  // The frozen matrix grants report-settings:view to Super Admin and Admin only,
  // so neither the Manager nor the Intern — who cannot see the report
  // configuration this notification is about — is told it ran.
  assert.equal((await listFor(stack, "cmp_001", "usr_admin")).total, 1);
  assert.equal((await listFor(stack, "cmp_001", "usr_manager")).total, 0);
  assert.equal((await listFor(stack, "cmp_001", "usr_intern")).total, 0);
});

test("the integration audience differs from the report audience, per the frozen matrix", async () => {
  const stack = buildStack();

  await observeRequest(stack.middleware, { companyId: "cmp_001", userId: "usr_manager", role: "Manager" });
  await observeRequest(stack.middleware, { companyId: "cmp_001", userId: "usr_employee", role: "Employee" });

  await stack.systemNotifier.notifySystem({
    companyId: "cmp_001",
    permission: INTEGRATION_NOTIFICATION_PERMISSION,
    type: "FAILURE",
    message: "Synchronization failed for \"Inventory ERP\". The integration requires attention."
  });

  assert.equal((await listFor(stack, "cmp_001", "usr_manager")).total, 1);
  assert.equal((await listFor(stack, "cmp_001", "usr_employee")).total, 0);
});

test("a fanned-out notification is an ordinary user-owned document, readable and mutable like any other", async () => {
  const stack = buildStack();

  await observeRequest(stack.middleware, { companyId: "cmp_001", userId: "usr_admin", role: "Admin" });
  await stack.systemNotifier.notifySystem({
    companyId: "cmp_001",
    permission: REPORT_NOTIFICATION_PERMISSION,
    message: "The 2026-08-26 report has been generated."
  });

  const owner = { companyId: "cmp_001", userId: "usr_admin" };
  const listed = await listFor(stack, "cmp_001", "usr_admin");

  assert.equal(listed.unreadCount, 1);

  const id = listed.items[0].notificationId;

  // Every one of the six frozen read/update/delete rows works on it unchanged.
  assert.equal((await stack.notifications.get.execute(owner, id)).notificationId, id);
  assert.equal((await stack.notifications.markRead.execute(owner, id)).isRead, true);
  assert.equal((await listFor(stack, "cmp_001", "usr_admin")).unreadCount, 0);

  await stack.notifications.delete.execute(owner, id);
  assert.equal((await listFor(stack, "cmp_001", "usr_admin")).total, 0);
});

test("the stored notification is indistinguishable in shape from a Milestone 21 one", async () => {
  const stack = buildStack();

  await observeRequest(stack.middleware, { companyId: "cmp_001", userId: "usr_admin", role: "Admin" });
  await stack.systemNotifier.notifySystem({
    companyId: "cmp_001",
    permission: REPORT_NOTIFICATION_PERMISSION,
    message: "The 2026-08-26 report has been generated."
  });

  const [document] = stack.firestore.documents("notifications");

  assert.deepEqual(Object.keys(document).sort(), [
    "companyId",
    "createdAt",
    "isRead",
    "message",
    "notificationId",
    "redirectPath",
    "type",
    "updatedAt",
    "userId"
  ]);
  assert.equal(document.type, "SUCCESS");
  assert.equal(document.redirectPath, null, "Milestone 21 decision D5 still holds — no route map exists");
  assert.equal(document.userId, "usr_admin", "there is no broadcast recipient value");
});

test("a FAILURE notification stores the FAILURE type", async () => {
  const stack = buildStack();

  await observeRequest(stack.middleware, { companyId: "cmp_001", userId: "usr_admin", role: "Admin" });
  await stack.systemNotifier.notifySystem({
    companyId: "cmp_001",
    permission: INTEGRATION_NOTIFICATION_PERMISSION,
    type: "FAILURE",
    message: "Synchronization failed for \"Inventory ERP\"."
  });

  assert.equal(stack.firestore.documents("notifications")[0].type, "FAILURE");
});

// --------------------------------------------------------------------------
// Tenant isolation
// --------------------------------------------------------------------------

test("one company's system event never reaches another company's users", async () => {
  const stack = buildStack();

  await observeRequest(stack.middleware, { companyId: "cmp_001", userId: "usr_ours", role: "Admin" });
  await observeRequest(stack.middleware, { companyId: "cmp_002", userId: "usr_theirs", role: "Admin" });

  await stack.systemNotifier.notifySystem({
    companyId: "cmp_001",
    permission: REPORT_NOTIFICATION_PERMISSION,
    message: "The 2026-08-26 report has been generated."
  });

  assert.equal((await listFor(stack, "cmp_001", "usr_ours")).total, 1);
  assert.equal((await listFor(stack, "cmp_002", "usr_theirs")).total, 0);
  assert.equal(stack.firestore.count("notifications"), 1);
});

test("the same userId at two companies is two different recipients", async () => {
  const stack = buildStack();

  await observeRequest(stack.middleware, { companyId: "cmp_001", userId: "usr_shared", role: "Admin" });
  await observeRequest(stack.middleware, { companyId: "cmp_002", userId: "usr_shared", role: "Intern" });

  await withoutRecipientWarnings(async () => {
    await stack.systemNotifier.notifySystem({
      companyId: "cmp_002",
      permission: REPORT_NOTIFICATION_PERMISSION,
      message: "The 2026-08-26 report has been generated."
    });
  });

  // The Intern at cmp_002 cannot read analytics, and the Admin at cmp_001 is
  // simply not part of this event's company.
  assert.equal(stack.firestore.count("notifications"), 0);
});

// --------------------------------------------------------------------------
// Custom roles (Milestone 22) resolve through the same path
// --------------------------------------------------------------------------

test("a company's custom AI role receives notifications once it is granted the permission", async () => {
  const stack = buildStack();

  // Milestone 22 documents: a company's main-application role string is matched
  // against ai_roles.mappedMainRole, and that role's ai_permissions document is
  // what enforcement reads.
  stack.firestore.seed("ai_roles", "role_ops", {
    aiRoleId: "role_ops",
    companyId: "cmp_001",
    roleName: "Operations Lead",
    mappedMainRole: "Operations Lead",
    isActive: true,
    createdAt: "2026-08-01T00:00:00.000Z",
    updatedAt: "2026-08-01T00:00:00.000Z"
  });
  stack.firestore.seed("ai_permissions", "perm_ops", {
    permissionId: "perm_ops",
    roleId: "role_ops",
    companyId: "cmp_001",
    permissions: [INTEGRATION_NOTIFICATION_PERMISSION],
    isActive: true,
    createdAt: "2026-08-01T00:00:00.000Z",
    updatedAt: "2026-08-01T00:00:00.000Z"
  });

  await observeRequest(stack.middleware, { companyId: "cmp_001", userId: "usr_ops", role: "Operations Lead" });

  await stack.systemNotifier.notifySystem({
    companyId: "cmp_001",
    permission: INTEGRATION_NOTIFICATION_PERMISSION,
    type: "FAILURE",
    message: "Synchronization failed for \"Inventory ERP\"."
  });

  assert.equal((await listFor(stack, "cmp_001", "usr_ops")).total, 1);

  // …and is *not* in the report audience, because its permission set says so.
  await withoutRecipientWarnings(async () => {
    await stack.systemNotifier.notifySystem({
      companyId: "cmp_001",
      permission: REPORT_NOTIFICATION_PERMISSION,
      message: "The 2026-08-26 report has been generated."
    });
  });

  assert.equal((await listFor(stack, "cmp_001", "usr_ops")).total, 1);
});

// --------------------------------------------------------------------------
// Degraded conditions
// --------------------------------------------------------------------------

test("a company nobody has ever opened the Copilot from is notified silently, not erroneously", async () => {
  const stack = buildStack();
  const warned: unknown[] = [];
  const restore = silenceConsoleWarn((...args) => warned.push(args));

  try {
    await stack.systemNotifier.notifySystem({
      companyId: "cmp_unseen",
      permission: REPORT_NOTIFICATION_PERMISSION,
      message: "The 2026-08-26 report has been generated."
    });
  } finally {
    restore();
  }

  assert.equal(stack.firestore.count("notifications"), 0);
  assert.equal(warned.length, 1);
});

test("observation is throttled, so a busy user costs one directory write per window", async () => {
  const stack = buildStack();

  for (let request = 0; request < 10; request += 1) {
    await observeRequest(stack.middleware, { companyId: "cmp_001", userId: "usr_admin", role: "Admin" });
  }

  assert.equal(stack.firestore.count("notification_recipients"), 1);

  // And one notification, not ten.
  await stack.systemNotifier.notifySystem({
    companyId: "cmp_001",
    permission: REPORT_NOTIFICATION_PERMISSION,
    message: "The 2026-08-26 report has been generated."
  });

  assert.equal((await listFor(stack, "cmp_001", "usr_admin")).total, 1);
});

test("a promoted user joins the audience on their very next request", async () => {
  const stack = buildStack();

  await observeRequest(stack.middleware, { companyId: "cmp_001", userId: "usr_person", role: "Intern" });
  await withoutRecipientWarnings(async () => {
    await stack.systemNotifier.notifySystem({
      companyId: "cmp_001",
      permission: REPORT_NOTIFICATION_PERMISSION,
      message: "First report."
    });
  });

  assert.equal((await listFor(stack, "cmp_001", "usr_person")).total, 0);

  // The role is part of the throttle key precisely so this is immediate rather
  // than up to a window later.
  await observeRequest(stack.middleware, { companyId: "cmp_001", userId: "usr_person", role: "Admin" });
  await stack.systemNotifier.notifySystem({
    companyId: "cmp_001",
    permission: REPORT_NOTIFICATION_PERMISSION,
    message: "Second report."
  });

  const listed = await listFor(stack, "cmp_001", "usr_person");
  assert.equal(listed.total, 1);
  assert.equal(listed.items[0].message, "Second report.");
});

test("a Redis outage stops the directory refreshing but leaves resolution working", async () => {
  const stack = buildStack();

  await observeRequest(stack.middleware, { companyId: "cmp_001", userId: "usr_admin", role: "Admin" });

  // Everything Redis-backed now fails: the observation throttle and the
  // permission cache alike.
  const broken = {
    get: async () => {
      throw new Error("connection refused");
    },
    set: async () => {
      throw new Error("connection refused");
    },
    del: async () => {
      throw new Error("connection refused");
    }
  };

  const recipientRepository = new FirestoreNotificationRecipientRepository(stack.firestore);
  const notificationRepository = new FirestoreNotificationRepository(stack.firestore);
  const degraded = new NotifySystemRecipientsUseCase(
    new ResolveNotificationRecipientsUseCase(
      recipientRepository,
      new CheckPermissionUseCase(new CachedPermissionRepository(new FirestorePermissionRepository(stack.firestore), broken))
    ),
    new CreateNotificationUseCase(notificationRepository)
  );

  const restoreError = silenceConsoleError();

  try {
    // A user already in the directory is still resolved: the permission cache
    // falls through to Firestore on a Redis error, exactly as Milestone 7
    // designed it.
    await degraded.notifySystem({
      companyId: "cmp_001",
      permission: REPORT_NOTIFICATION_PERMISSION,
      message: "The 2026-08-26 report has been generated."
    });

    // …while a *new* user's observation is skipped rather than forcing a
    // Firestore write on every request for the duration of the outage.
    const throttled = new RecordNotificationRecipientUseCase(
      recipientRepository,
      new RedisRecipientObservationThrottle(broken)
    );
    await throttled.observe({ companyId: "cmp_001", userId: "usr_new", role: "Admin" });
  } finally {
    restoreError();
  }

  assert.equal((await listFor(stack, "cmp_001", "usr_admin")).total, 1);
  assert.equal(stack.firestore.count("notification_recipients"), 1, "the new user was not recorded during the outage");
});

test("recipients and notifications land in their own collections, and nothing else is touched", async () => {
  const stack = buildStack();

  await observeRequest(stack.middleware, { companyId: "cmp_001", userId: "usr_admin", role: "Admin" });
  await stack.systemNotifier.notifySystem({
    companyId: "cmp_001",
    permission: REPORT_NOTIFICATION_PERMISSION,
    message: "The 2026-08-26 report has been generated."
  });

  assert.equal(stack.firestore.count("notification_recipients"), 1);
  assert.equal(stack.firestore.count("notifications"), 1);
  assert.equal(stack.firestore.count("activity_logs"), 0, "recipient resolution is not an audited activity");
  assert.equal(stack.firestore.count("conversations"), 0);
  assert.equal(stack.firestore.count("integrations"), 0);
});

import assert from "node:assert/strict";
import test from "node:test";

import { AVAILABLE_PERMISSIONS } from "../src/modules/ai-permissions/domain/constants/available-permissions.js";
import { DEFAULT_PERMISSION_MATRIX } from "../src/modules/ai-permissions/domain/constants/default-permission-matrix.js";
import {
  INTEGRATION_NOTIFICATION_PERMISSION,
  REPORT_DELIVERY_FAILURE_NOTIFICATION_PERMISSION,
  REPORT_NOTIFICATION_PERMISSION
} from "../src/modules/notifications/domain/constants/system-notification-audience.js";
import type { NotificationRecipientResolver } from "../src/modules/notifications/domain/ports/notification-recipient-resolver.js";
import type { NotificationRecord, Notifier } from "../src/modules/notifications/domain/ports/notifier.js";
import {
  MAX_SYSTEM_NOTIFICATION_RECIPIENTS,
  NotifySystemRecipientsUseCase
} from "../src/modules/notifications/usecase/notify-system-recipients.usecase.js";
import { silenceConsoleError, silenceConsoleWarn } from "./helpers/console.js";

/**
 * Milestone 25 — the tail of the Excalidraw's Recipient-Resolution Flow:
 * "Resolve userId[] → Create Notification → notifications → One Notification per
 * Recipient", and the audience constants that decide who that is.
 */

const resolverOf = (...userIds: string[]): NotificationRecipientResolver => ({
  execute: async () => userIds
});

type Recorder = Notifier & { written: NotificationRecord[] };

const recordingNotifier = (): Recorder => {
  const written: NotificationRecord[] = [];

  return { written, notify: async (entry: NotificationRecord) => void written.push(entry) };
};

const entry = {
  companyId: "cmp_001",
  permission: REPORT_NOTIFICATION_PERMISSION,
  message: "The 2026-08-26 report for \"Inventory ERP\" has been generated."
};

// --------------------------------------------------------------------------
// The audience constants
// --------------------------------------------------------------------------

test("every audience permission is in the frozen Final Permission List", () => {
  // A permission outside the vocabulary could never be granted to a role
  // (Milestone 22 validates against exactly this list), so an audience naming
  // one would silently resolve to nobody, forever.
  for (const permission of [
    REPORT_NOTIFICATION_PERMISSION,
    INTEGRATION_NOTIFICATION_PERMISSION,
    REPORT_DELIVERY_FAILURE_NOTIFICATION_PERMISSION
  ]) {
    assert.ok(
      (AVAILABLE_PERMISSIONS as readonly string[]).includes(permission),
      `${permission} is not a grantable permission`
    );
  }
});

test("every audience permission is held by at least one default role", () => {
  // Otherwise a company that has not configured custom roles would never
  // receive a scheduled notification at all.
  for (const permission of [
    REPORT_NOTIFICATION_PERMISSION,
    INTEGRATION_NOTIFICATION_PERMISSION,
    REPORT_DELIVERY_FAILURE_NOTIFICATION_PERMISSION
  ]) {
    const roles = Object.entries(DEFAULT_PERMISSION_MATRIX)
      .filter(([, permissions]) => permissions.includes(permission))
      .map(([role]) => role);

    assert.ok(roles.length > 0, `no default role holds ${permission}`);
    assert.ok(roles.includes("Super Admin"), `Super Admin must hold ${permission}`);
  }
});

// --------------------------------------------------------------------------
// Fan-out
// --------------------------------------------------------------------------

test("one notification is created per resolved recipient", async () => {
  const notifier = recordingNotifier();

  await new NotifySystemRecipientsUseCase(resolverOf("usr_a", "usr_b", "usr_c"), notifier).notifySystem(entry);

  assert.deepEqual(
    notifier.written.map((record) => record.userId),
    ["usr_a", "usr_b", "usr_c"]
  );
  for (const record of notifier.written) {
    assert.equal(record.companyId, "cmp_001");
    assert.equal(record.message, entry.message);
  }
});

test("the fan-out passes the requested permission to the resolver", async () => {
  const asked: Array<[string, string]> = [];
  const resolver: NotificationRecipientResolver = {
    execute: async (companyId: string, permission: string) => {
      asked.push([companyId, permission]);
      return [];
    }
  };
  const restore = silenceConsoleWarn();

  try {
    await new NotifySystemRecipientsUseCase(resolver, recordingNotifier()).notifySystem({
      ...entry,
      permission: INTEGRATION_NOTIFICATION_PERMISSION
    });
  } finally {
    restore();
  }

  assert.deepEqual(asked, [["cmp_001", INTEGRATION_NOTIFICATION_PERMISSION]]);
});

test("the notification type is carried through, so a failure is stored as FAILURE", async () => {
  const notifier = recordingNotifier();

  await new NotifySystemRecipientsUseCase(resolverOf("usr_a"), notifier).notifySystem({
    ...entry,
    type: "FAILURE"
  });

  assert.equal(notifier.written[0].type, "FAILURE");
});

test("no recipients means no notification and no error", async () => {
  const warned: unknown[] = [];
  const restore = silenceConsoleWarn((...args) => warned.push(args));
  const notifier = recordingNotifier();

  try {
    await new NotifySystemRecipientsUseCase(resolverOf(), notifier).notifySystem(entry);
  } finally {
    restore();
  }

  assert.deepEqual(notifier.written, []);
  const message = JSON.stringify(warned[0]);
  assert.match(message, /cmp_001/);
  assert.doesNotMatch(message, /Inventory ERP/, "the message text must not be logged");
});

test("fan-out is bounded so one tick cannot become an unbounded write burst", async () => {
  const many = Array.from({ length: MAX_SYSTEM_NOTIFICATION_RECIPIENTS + 25 }, (_unused, index) => `usr_${index}`);
  const notifier = recordingNotifier();

  await new NotifySystemRecipientsUseCase(resolverOf(...many), notifier).notifySystem(entry);

  assert.equal(notifier.written.length, MAX_SYSTEM_NOTIFICATION_RECIPIENTS);
});

// --------------------------------------------------------------------------
// Failure isolation (approved decision 14)
// --------------------------------------------------------------------------

test("notifySystem never rejects when the resolver throws", async () => {
  const restore = silenceConsoleError();

  try {
    const failing: NotificationRecipientResolver = {
      execute: async () => {
        throw new Error("directory unavailable");
      }
    };

    await new NotifySystemRecipientsUseCase(failing, recordingNotifier()).notifySystem(entry);
  } finally {
    restore();
  }
});

test("one recipient's failed write does not stop the others", async () => {
  // `Notifier.notify` never rejects by contract (M21), so this drives the
  // guarantee rather than assuming it: a notifier that throws for one user must
  // still leave the rest notified.
  const written: string[] = [];
  const partiallyFailing: Notifier = {
    notify: async (record: NotificationRecord) => {
      if (record.userId === "usr_b") {
        throw new Error("firestore unavailable");
      }

      written.push(record.userId);
    }
  };
  const restore = silenceConsoleError();

  try {
    await new NotifySystemRecipientsUseCase(resolverOf("usr_a", "usr_b", "usr_c"), partiallyFailing).notifySystem(entry);
  } finally {
    restore();
  }

  assert.deepEqual(written, ["usr_a", "usr_c"]);
});

test("a notification message is never logged, even on failure", async () => {
  const logged: unknown[] = [];
  const restore = silenceConsoleError((...args) => logged.push(args));

  try {
    const failing: NotificationRecipientResolver = {
      execute: async () => {
        throw new Error("directory unavailable");
      }
    };

    await new NotifySystemRecipientsUseCase(failing, recordingNotifier()).notifySystem(entry);
  } finally {
    restore();
  }

  const message = JSON.stringify(logged[0]);
  assert.match(message, /cmp_001/);
  assert.match(message, /directory unavailable/);
  assert.doesNotMatch(message, /Inventory ERP/);
});

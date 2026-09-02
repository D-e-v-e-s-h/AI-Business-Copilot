import assert from "node:assert/strict";
import test from "node:test";

import { REPORT_NOTIFICATION_REDIRECT_PATH } from "../src/modules/notifications/domain/constants/system-notification-audience.js";
import type { Notification } from "../src/modules/notifications/domain/entities/notification.entity.js";
import type { NotificationRepository } from "../src/modules/notifications/domain/repository/notification.repository.js";
import { CreateNotificationUseCase } from "../src/modules/notifications/usecase/create-notification.usecase.js";
import { NotifySystemRecipientsUseCase } from "../src/modules/notifications/usecase/notify-system-recipients.usecase.js";

/**
 * Milestone 40 — `redirectPath`.
 *
 * The field has been on the Excalidraw's `notifications` collection since it was
 * frozen, and was written as `null` on every notification because the earlier
 * milestones recorded that no frontend route map existed. That was true of four
 * of the five triggers and **not** of the fifth: the canvas's own sample
 * notification document carries `"redirectPath": "/reports"`.
 *
 * So exactly one destination is defined, and exactly one trigger sets it. The
 * other four keep storing `null` — inventing paths for them would send a reader
 * somewhere that may not exist.
 */

class RecordingRepository implements Pick<NotificationRepository, "save"> {
  public readonly saved: Notification[] = [];

  public async save(notification: Notification): Promise<void> {
    this.saved.push(notification);
  }
}

const aCreateUseCase = () => {
  const repository = new RecordingRepository();
  const useCase = new CreateNotificationUseCase(repository as unknown as NotificationRepository);

  return { repository, useCase };
};

/* ------------------------------------------------------------------ *
 * The write path.
 * ------------------------------------------------------------------ */

test("a trigger that supplies no redirectPath still stores null", async () => {
  // Integration Created, Tools Generated, Report Delivery Failed and
  // Integration Failed all take this path — unchanged by this milestone.
  const { repository, useCase } = aCreateUseCase();

  await useCase.notify({ companyId: "company-1", userId: "usr_001", message: "Integration created." });

  assert.equal(repository.saved.length, 1);
  assert.equal(repository.saved[0]?.redirectPath, null, "absent must mean null, not undefined");
  assert.ok("redirectPath" in repository.saved[0]!, "the frozen collection's field is always present");
});

test("an explicit null is indistinguishable from an omitted field", async () => {
  const { repository, useCase } = aCreateUseCase();

  await useCase.notify({ companyId: "company-1", userId: "usr_001", message: "x", redirectPath: null });

  assert.equal(repository.saved[0]?.redirectPath, null);
});

test("a supplied redirectPath is stored verbatim", async () => {
  const { repository, useCase } = aCreateUseCase();

  await useCase.notify({
    companyId: "company-1",
    userId: "usr_001",
    message: "The 2026-09-01 report has been generated.",
    redirectPath: REPORT_NOTIFICATION_REDIRECT_PATH
  });

  assert.equal(repository.saved[0]?.redirectPath, "/reports");
});

/* ------------------------------------------------------------------ *
 * The one defined destination.
 * ------------------------------------------------------------------ */

test("the report destination is the frontend route the canvas names", () => {
  assert.equal(REPORT_NOTIFICATION_REDIRECT_PATH, "/reports");
  // A page, not this API: a reader is a person in a browser, and `/api/reports`
  // would hand them a JSON document.
  assert.doesNotMatch(REPORT_NOTIFICATION_REDIRECT_PATH, /^\/api\//);
});

/* ------------------------------------------------------------------ *
 * System fan-out forwards it to every resolved recipient.
 * ------------------------------------------------------------------ */

test("a system notification gives every resolved recipient the same destination", async () => {
  const delivered: Array<{ userId: string; redirectPath?: string | null }> = [];

  const useCase = new NotifySystemRecipientsUseCase(
    { execute: async () => ["usr_a", "usr_b"] } as never,
    {
      notify: async (entry: { userId: string; redirectPath?: string | null }) => {
        delivered.push({ userId: entry.userId, redirectPath: entry.redirectPath });
      }
    } as never
  );

  await useCase.notifySystem({
    companyId: "company-1",
    permission: "report-settings:view",
    message: "The 2026-09-01 report has been generated.",
    redirectPath: REPORT_NOTIFICATION_REDIRECT_PATH
  });

  assert.deepEqual(
    delivered,
    [
      { userId: "usr_a", redirectPath: "/reports" },
      { userId: "usr_b", redirectPath: "/reports" }
    ],
    "a fanned-out notification must point its whole audience at the same place"
  );
});

test("a system notification without a destination still forwards nothing", async () => {
  const delivered: Array<string | null | undefined> = [];

  const useCase = new NotifySystemRecipientsUseCase(
    { execute: async () => ["usr_a"] } as never,
    {
      notify: async (entry: { redirectPath?: string | null }) => {
        delivered.push(entry.redirectPath);
      }
    } as never
  );

  // Report Delivery Failed and Integration Failed both take this path.
  await useCase.notifySystem({
    companyId: "company-1",
    permission: "report-settings:view",
    message: "Report delivery failed."
  });

  assert.deepEqual(delivered, [undefined], "which the write path turns into null");
});

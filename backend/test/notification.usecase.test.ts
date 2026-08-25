import assert from "node:assert/strict";
import test from "node:test";

import type { Notification } from "../src/modules/notifications/domain/entities/notification.entity.js";
import type {
  ListNotificationsFilter,
  ListNotificationsResult,
  NotificationOwner,
  NotificationRepository
} from "../src/modules/notifications/domain/repository/notification.repository.js";
import { CreateNotificationUseCase } from "../src/modules/notifications/usecase/create-notification.usecase.js";
import { DeleteAllNotificationsUseCase } from "../src/modules/notifications/usecase/delete-all-notifications.usecase.js";
import { DeleteNotificationUseCase } from "../src/modules/notifications/usecase/delete-notification.usecase.js";
import { GetNotificationUseCase } from "../src/modules/notifications/usecase/get-notification.usecase.js";
import { ListNotificationsUseCase } from "../src/modules/notifications/usecase/list-notifications.usecase.js";
import { MarkAllNotificationsReadUseCase } from "../src/modules/notifications/usecase/mark-all-notifications-read.usecase.js";
import { MarkNotificationReadUseCase } from "../src/modules/notifications/usecase/mark-notification-read.usecase.js";
import { AppError } from "../src/shared/errors/app-error.js";

const owner: NotificationOwner = { companyId: "company-1", userId: "usr_001" };

const notification = (overrides: Partial<Notification> = {}): Notification => ({
  notificationId: "not-1",
  companyId: "company-1",
  userId: "usr_001",
  type: "SUCCESS",
  message: "AI tools are ready.",
  isRead: false,
  redirectPath: null,
  createdAt: "2026-08-25T10:00:00.000Z",
  updatedAt: "2026-08-25T10:00:00.000Z",
  ...overrides
});

/** A repository that records what it was asked to do, with overridable reads. */
class FakeNotificationRepository implements NotificationRepository {
  public readonly saved: Notification[] = [];

  public readonly deleted: string[] = [];

  public markAllReadCalls: Array<[NotificationOwner, string]> = [];

  public deleteAllCalls: NotificationOwner[] = [];

  public constructor(
    private readonly stored: Notification | null = null,
    private readonly listResult: ListNotificationsResult = { items: [], total: 0, unreadCount: 0 }
  ) {}

  public async save(value: Notification): Promise<void> {
    this.saved.push(value);
  }

  public async findById(_owner: NotificationOwner, _notificationId: string): Promise<Notification | null> {
    return this.stored;
  }

  public async listByOwner(_owner: NotificationOwner, _filter: ListNotificationsFilter): Promise<ListNotificationsResult> {
    return this.listResult;
  }

  public async markAllRead(target: NotificationOwner, updatedAt: string): Promise<number> {
    this.markAllReadCalls.push([target, updatedAt]);

    return 3;
  }

  public async deleteById(_owner: NotificationOwner, notificationId: string): Promise<boolean> {
    this.deleted.push(notificationId);

    return true;
  }

  public async deleteAll(target: NotificationOwner): Promise<number> {
    this.deleteAllCalls.push(target);

    return 7;
  }
}

/* ------------------------------------------------------- create (the Notifier) */

test("CreateNotificationUseCase stores a SUCCESS, unread notification with a null redirectPath", async () => {
  const repository = new FakeNotificationRepository();

  await new CreateNotificationUseCase(repository).notify({
    companyId: "company-1",
    userId: "usr_001",
    message: "Integration \"Inventory ERP\" was created successfully."
  });

  const [saved] = repository.saved;
  assert.ok(saved);
  assert.equal(saved.companyId, "company-1");
  assert.equal(saved.userId, "usr_001");
  // Decision D4: type defaults to SUCCESS, mirroring M20's status default.
  assert.equal(saved.type, "SUCCESS");
  assert.equal(saved.isRead, false);
  // Decision D5: no frontend route map exists, so nothing is invented.
  assert.equal(saved.redirectPath, null);
  assert.equal(saved.message, 'Integration "Inventory ERP" was created successfully.');
  assert.ok(saved.notificationId.length > 0);
  assert.equal(saved.createdAt, saved.updatedAt);
});

test("CreateNotificationUseCase honours an explicit FAILURE type", async () => {
  const repository = new FakeNotificationRepository();

  await new CreateNotificationUseCase(repository).notify({
    companyId: "company-1",
    userId: "usr_001",
    type: "FAILURE",
    message: "Something went wrong."
  });

  assert.equal(repository.saved[0]?.type, "FAILURE");
});

test("CreateNotificationUseCase bounds the stored message", async () => {
  const repository = new FakeNotificationRepository();

  await new CreateNotificationUseCase(repository).notify({
    companyId: "company-1",
    userId: "usr_001",
    message: "x".repeat(1000)
  });

  assert.ok((repository.saved[0]?.message.length ?? 0) <= 300);
});

test("CreateNotificationUseCase never rejects when the repository fails", async () => {
  // The guarantee that keeps a notification write from failing a business
  // operation that already succeeded. Implemented once, here, so no trigger site
  // needs its own try/catch.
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

  const errors: unknown[] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => errors.push(args);

  try {
    await new CreateNotificationUseCase(failing).notify({
      companyId: "company-1",
      userId: "usr_001",
      message: "secret-bearing message"
    });
  } finally {
    console.error = original;
  }

  assert.equal(errors.length, 1);
  // Identifiers and the error message only — never the notification text.
  assert.equal(JSON.stringify(errors).includes("secret-bearing message"), false);
});

/* ------------------------------------------------------------------- read side */

test("ListNotificationsUseCase returns pagination metadata and the owner's unread count", async () => {
  const repository = new FakeNotificationRepository(null, {
    items: [notification()],
    total: 25,
    unreadCount: 4
  });

  const result = await new ListNotificationsUseCase(repository).execute({ owner, page: 2, limit: 10 });

  assert.equal(result.total, 25);
  assert.equal(result.page, 2);
  assert.equal(result.limit, 10);
  assert.equal(result.totalPages, 3);
  assert.equal(result.unreadCount, 4);
  assert.equal(result.items.length, 1);
});

test("ListNotificationsUseCase passes the isRead filter and the owner through", async () => {
  let captured: [NotificationOwner, ListNotificationsFilter] | undefined;
  const repository = new FakeNotificationRepository();
  repository.listByOwner = async (target, filter) => {
    captured = [target, filter];

    return { items: [], total: 0, unreadCount: 0 };
  };

  await new ListNotificationsUseCase(repository).execute({ owner, isRead: false, page: 1, limit: 20 });

  assert.deepEqual(captured?.[0], owner);
  assert.equal(captured?.[1].isRead, false);
});

test("GetNotificationUseCase returns the notification when the owner matches", async () => {
  const stored = notification();
  const result = await new GetNotificationUseCase(new FakeNotificationRepository(stored)).execute(owner, "not-1");

  assert.deepEqual(result, stored);
});

test("GetNotificationUseCase throws 404 for a missing or another owner's notification", async () => {
  const useCase = new GetNotificationUseCase(new FakeNotificationRepository(null));

  await assert.rejects(
    () => useCase.execute(owner, "not-1"),
    (error: unknown) => {
      assert.ok(error instanceof AppError);
      assert.equal(error.statusCode, 404);
      assert.equal(error.code, "NOT_FOUND");
      assert.equal(error.message, "Notification not found.");

      return true;
    }
  );
});

/* ----------------------------------------------------------------- mark as read */

test("MarkNotificationReadUseCase flips isRead and moves updatedAt", async () => {
  const stored = notification();
  const repository = new FakeNotificationRepository(stored);
  const useCase = new MarkNotificationReadUseCase(new GetNotificationUseCase(repository), repository);

  const result = await useCase.execute(owner, "not-1");

  assert.equal(result.isRead, true);
  assert.notEqual(result.updatedAt, stored.updatedAt);
  assert.equal(result.createdAt, stored.createdAt);
  assert.equal(repository.saved.length, 1);
  assert.equal(repository.saved[0]?.isRead, true);
});

test("MarkNotificationReadUseCase is idempotent and does not rewrite an already-read notification", async () => {
  // Rewriting would move updatedAt, losing when it was *actually* read.
  const stored = notification({ isRead: true, updatedAt: "2026-08-25T11:00:00.000Z" });
  const repository = new FakeNotificationRepository(stored);
  const useCase = new MarkNotificationReadUseCase(new GetNotificationUseCase(repository), repository);

  const result = await useCase.execute(owner, "not-1");

  assert.equal(result.isRead, true);
  assert.equal(result.updatedAt, "2026-08-25T11:00:00.000Z");
  assert.equal(repository.saved.length, 0, "an already-read notification must not be written again");
});

test("MarkNotificationReadUseCase propagates the 404 and writes nothing", async () => {
  const repository = new FakeNotificationRepository(null);
  const useCase = new MarkNotificationReadUseCase(new GetNotificationUseCase(repository), repository);

  await assert.rejects(() => useCase.execute(owner, "missing"), AppError);
  assert.equal(repository.saved.length, 0);
});

test("MarkAllNotificationsReadUseCase returns the updated count and scopes to the owner", async () => {
  const repository = new FakeNotificationRepository();

  const result = await new MarkAllNotificationsReadUseCase(repository).execute(owner);

  assert.deepEqual(result, { updatedCount: 3 });
  assert.deepEqual(repository.markAllReadCalls[0]?.[0], owner);
  assert.ok(repository.markAllReadCalls[0]?.[1], "an updatedAt timestamp is supplied by the use case");
});

/* --------------------------------------------------------------------- deletes */

test("DeleteNotificationUseCase hard-deletes and returns the removed notification", async () => {
  const stored = notification();
  const repository = new FakeNotificationRepository(stored);
  const useCase = new DeleteNotificationUseCase(new GetNotificationUseCase(repository), repository);

  const result = await useCase.execute(owner, "not-1");

  assert.deepEqual(result, stored);
  assert.deepEqual(repository.deleted, ["not-1"]);
  // Decision D6: a hard delete, so nothing is written back with a DELETED status.
  assert.equal(repository.saved.length, 0);
});

test("DeleteNotificationUseCase propagates the 404 and deletes nothing", async () => {
  const repository = new FakeNotificationRepository(null);
  const useCase = new DeleteNotificationUseCase(new GetNotificationUseCase(repository), repository);

  await assert.rejects(() => useCase.execute(owner, "missing"), AppError);
  assert.deepEqual(repository.deleted, []);
});

test("DeleteAllNotificationsUseCase returns the deleted count and scopes to the owner", async () => {
  const repository = new FakeNotificationRepository();

  const result = await new DeleteAllNotificationsUseCase(repository).execute(owner);

  assert.deepEqual(result, { deletedCount: 7 });
  assert.deepEqual(repository.deleteAllCalls, [owner]);
});

import assert from "node:assert/strict";
import test from "node:test";

import { FirestoreNotificationRepository } from "../src/infrastructure/firestore/repository/notification.repository.js";
import type { Notification } from "../src/modules/notifications/domain/entities/notification.entity.js";
import type { NotificationOwner } from "../src/modules/notifications/domain/repository/notification.repository.js";
import { FakeFirestore } from "./helpers/firestore.js";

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

const build = (...seed: Notification[]): { firestore: FakeFirestore; repository: FirestoreNotificationRepository } => {
  const firestore = new FakeFirestore();

  for (const value of seed) {
    firestore.seed("notifications", value.notificationId, { ...value });
  }

  return { firestore, repository: new FirestoreNotificationRepository(firestore) };
};

/* ------------------------------------------------------------- save / findById */

test("save writes to the notifications collection and findById reads it back", async () => {
  const { firestore, repository } = build();
  const value = notification();

  await repository.save(value);

  assert.equal(firestore.count("notifications"), 1);
  assert.deepEqual(await repository.findById(owner, "not-1"), value);
});

test("findById returns null for a missing notification", async () => {
  const { repository } = build();

  assert.equal(await repository.findById(owner, "missing"), null);
});

test("findById refuses another user's and another company's notification identically", async () => {
  const { repository } = build(
    notification({ notificationId: "other-user", userId: "usr_002" }),
    notification({ notificationId: "other-company", companyId: "company-2" })
  );

  // Both read as absent, so a 404 cannot be told apart from "does not exist".
  assert.equal(await repository.findById(owner, "other-user"), null);
  assert.equal(await repository.findById(owner, "other-company"), null);
});

/* ------------------------------------------------------------------ listByOwner */

test("listByOwner returns only the owner's notifications", async () => {
  const { repository } = build(
    notification({ notificationId: "mine-1" }),
    notification({ notificationId: "mine-2" }),
    notification({ notificationId: "theirs", userId: "usr_002" }),
    notification({ notificationId: "other-co", companyId: "company-2" })
  );

  const result = await repository.listByOwner(owner, { page: 1, limit: 20 });

  assert.equal(result.total, 2);
  assert.deepEqual(
    result.items.map((item) => item.notificationId).sort(),
    ["mine-1", "mine-2"]
  );
});

test("listByOwner orders newest first with notificationId as a deterministic tie-breaker", async () => {
  const { repository } = build(
    notification({ notificationId: "b", createdAt: "2026-08-25T10:00:00.000Z" }),
    notification({ notificationId: "c", createdAt: "2026-08-25T12:00:00.000Z" }),
    // Same timestamp as "b" — the tie-break must be stable across pages.
    notification({ notificationId: "a", createdAt: "2026-08-25T10:00:00.000Z" })
  );

  const result = await repository.listByOwner(owner, { page: 1, limit: 20 });

  assert.deepEqual(
    result.items.map((item) => item.notificationId),
    ["c", "b", "a"]
  );
});

test("listByOwner paginates without showing or skipping a document", async () => {
  const seed = Array.from({ length: 5 }, (_, index) =>
    notification({ notificationId: `not-${index}`, createdAt: `2026-08-25T10:0${index}:00.000Z` })
  );
  const { repository } = build(...seed);

  const first = await repository.listByOwner(owner, { page: 1, limit: 2 });
  const second = await repository.listByOwner(owner, { page: 2, limit: 2 });
  const third = await repository.listByOwner(owner, { page: 3, limit: 2 });

  assert.equal(first.total, 5);
  assert.deepEqual(
    [...first.items, ...second.items, ...third.items].map((item) => item.notificationId),
    ["not-4", "not-3", "not-2", "not-1", "not-0"]
  );
});

test("listByOwner filters by isRead in both directions", async () => {
  const { repository } = build(
    notification({ notificationId: "unread-1" }),
    notification({ notificationId: "unread-2" }),
    notification({ notificationId: "read-1", isRead: true })
  );

  const unread = await repository.listByOwner(owner, { isRead: false, page: 1, limit: 20 });
  const read = await repository.listByOwner(owner, { isRead: true, page: 1, limit: 20 });

  assert.equal(unread.total, 2);
  assert.equal(read.total, 1);
  assert.equal(read.items[0]?.notificationId, "read-1");
});

test("unreadCount is computed over all the owner's notifications, not the filtered page", async () => {
  // A badge count must not change as the client pages or switches tabs.
  const { repository } = build(
    notification({ notificationId: "unread-1" }),
    notification({ notificationId: "unread-2" }),
    notification({ notificationId: "unread-3" }),
    notification({ notificationId: "read-1", isRead: true }),
    notification({ notificationId: "theirs", userId: "usr_002" })
  );

  const all = await repository.listByOwner(owner, { page: 1, limit: 1 });
  const readOnly = await repository.listByOwner(owner, { isRead: true, page: 1, limit: 20 });

  assert.equal(all.unreadCount, 3);
  assert.equal(readOnly.unreadCount, 3, "the unread count must not depend on the isRead filter");
  assert.equal(all.items.length, 1, "the page itself is still limited");
});

/* ------------------------------------------------------------------ markAllRead */

test("markAllRead marks only the owner's unread notifications and reports the count", async () => {
  const { repository } = build(
    notification({ notificationId: "unread-1" }),
    notification({ notificationId: "unread-2" }),
    notification({ notificationId: "read-1", isRead: true, updatedAt: "2026-08-25T09:00:00.000Z" }),
    notification({ notificationId: "theirs", userId: "usr_002" })
  );

  const updated = await repository.markAllRead(owner, "2026-08-25T13:00:00.000Z");

  assert.equal(updated, 2);

  const mine = await repository.listByOwner(owner, { page: 1, limit: 20 });
  assert.equal(mine.unreadCount, 0);
  // An already-read notification keeps its original updatedAt: it records when
  // it was actually read, not when read-all last ran.
  assert.equal(mine.items.find((item) => item.notificationId === "read-1")?.updatedAt, "2026-08-25T09:00:00.000Z");
  assert.equal(mine.items.find((item) => item.notificationId === "unread-1")?.updatedAt, "2026-08-25T13:00:00.000Z");

  // The other user's notification is untouched.
  const theirs = await repository.listByOwner({ companyId: "company-1", userId: "usr_002" }, { page: 1, limit: 20 });
  assert.equal(theirs.unreadCount, 1);
});

test("markAllRead on an empty collection reports zero", async () => {
  const { repository } = build();

  assert.equal(await repository.markAllRead(owner, "2026-08-25T13:00:00.000Z"), 0);
});

test("markAllRead handles more notifications than one bulk chunk", async () => {
  // BULK_WRITE_CHUNK_SIZE is 50; 120 documents proves the chunk loop advances.
  const seed = Array.from({ length: 120 }, (_, index) => notification({ notificationId: `not-${index}` }));
  const { repository } = build(...seed);

  assert.equal(await repository.markAllRead(owner, "2026-08-25T13:00:00.000Z"), 120);
  assert.equal((await repository.listByOwner(owner, { page: 1, limit: 1 })).unreadCount, 0);
});

/* --------------------------------------------------------------------- deletes */

test("deleteById hard-deletes the document", async () => {
  const { firestore, repository } = build(notification());

  assert.equal(await repository.deleteById(owner, "not-1"), true);
  assert.equal(firestore.count("notifications"), 0, "the document is removed, not flagged");
  assert.equal(await repository.findById(owner, "not-1"), null);
});

test("deleteById refuses another owner's notification and leaves it in place", async () => {
  const { firestore, repository } = build(
    notification({ notificationId: "theirs", userId: "usr_002" }),
    notification({ notificationId: "other-co", companyId: "company-2" })
  );

  assert.equal(await repository.deleteById(owner, "theirs"), false);
  assert.equal(await repository.deleteById(owner, "other-co"), false);
  assert.equal(await repository.deleteById(owner, "missing"), false);
  assert.equal(firestore.count("notifications"), 2, "ownership is re-checked at the repository layer");
});

test("deleteAll clears only the owner's notifications", async () => {
  const { firestore, repository } = build(
    notification({ notificationId: "mine-1" }),
    notification({ notificationId: "mine-2" }),
    notification({ notificationId: "theirs", userId: "usr_002" }),
    notification({ notificationId: "other-co", companyId: "company-2" })
  );

  assert.equal(await repository.deleteAll(owner), 2);
  assert.equal(firestore.count("notifications"), 2);
  assert.deepEqual(
    firestore
      .documents("notifications")
      .map((document) => document.notificationId)
      .sort(),
    ["other-co", "theirs"]
  );
});

test("deleteAll on an empty collection reports zero", async () => {
  const { repository } = build();

  assert.equal(await repository.deleteAll(owner), 0);
});

test("deleteAll handles more notifications than one bulk chunk", async () => {
  const seed = Array.from({ length: 120 }, (_, index) => notification({ notificationId: `not-${index}` }));
  const { firestore, repository } = build(...seed);

  assert.equal(await repository.deleteAll(owner), 120);
  assert.equal(firestore.count("notifications"), 0);
});

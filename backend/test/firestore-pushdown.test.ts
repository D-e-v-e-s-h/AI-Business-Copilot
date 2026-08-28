import assert from "node:assert/strict";
import test from "node:test";

import { FirestoreActivityLogRepository } from "../src/infrastructure/firestore/repository/activity-log.repository.js";
import { FirestoreAnalyticsRepository } from "../src/infrastructure/firestore/repository/analytics.repository.js";
import { FirestoreConversationRepository } from "../src/infrastructure/firestore/repository/conversation.repository.js";
import { FirestoreMessageRepository } from "../src/infrastructure/firestore/repository/message.repository.js";
import { FirestoreNotificationRepository } from "../src/infrastructure/firestore/repository/notification.repository.js";
import { FakeFirestore } from "./helpers/firestore.js";

/**
 * Milestone 30 — the pushdown itself.
 *
 * The eight list methods used to read their whole filtered set and sort,
 * paginate and count it in Node. Every existing repository suite asserts the
 * *results*, and their passing unchanged is what proves this refactor preserved
 * behaviour. What they cannot see is the property the milestone actually exists
 * for — that a page no longer costs a read of everything behind it — so that is
 * asserted here, alongside the ordering edges the pushdown moved into Firestore:
 * ties, the mixed-direction conversation ordering (decision D5), and the
 * missing-field exclusion accepted as decision D1.
 */

/** Counts the documents each query actually hands back. */
class CountingFirestore {
  public readonly store = new FakeFirestore();

  public documentsRead = 0;

  public collection(name: string): unknown {
    return this.wrap(this.store.collection(name));
  }

  private wrap(query: any): any {
    const self = this;

    return {
      doc: (id: string) => query.doc(id),
      where: (field: string, op: string, value: unknown) => self.wrap(query.where(field, op, value)),
      orderBy: (field: string, direction: string) => self.wrap(query.orderBy(field, direction)),
      offset: (count: number) => self.wrap(query.offset(count)),
      limit: (count: number) => self.wrap(query.limit(count)),
      count: () => query.count(),
      get: async () => {
        const snapshot = await query.get();
        self.documentsRead += snapshot.docs.length;

        return snapshot;
      }
    };
  }
}

const owner = { companyId: "cmp-1", userId: "usr-1" };
const page = { page: 1, limit: 10 };

const conversation = (id: string, lastMessageAt: string, status = "ACTIVE") => ({
  conversationId: id,
  companyId: owner.companyId,
  applicationId: "app-1",
  userId: owner.userId,
  title: id,
  status,
  lastMessageAt,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: lastMessageAt
});

const notification = (id: string, createdAt: string, isRead: boolean) => ({
  notificationId: id,
  companyId: owner.companyId,
  userId: owner.userId,
  type: "SUCCESS",
  message: id,
  isRead,
  redirectPath: null,
  createdAt,
  updatedAt: createdAt
});

const activityLog = (id: string, createdAt: string) => ({
  activityLogId: id,
  companyId: owner.companyId,
  userId: owner.userId,
  action: "UPDATE",
  resource: "INTEGRATION",
  resourceId: "int-1",
  status: "SUCCESS",
  metadata: {},
  createdAt
});

const message = (id: string, createdAt: string) => ({
  messageId: id,
  conversationId: "conv-1",
  companyId: owner.companyId,
  applicationId: "app-1",
  userId: owner.userId,
  senderType: "USER",
  content: id,
  contentType: "TEXT",
  status: "COMPLETED",
  toolsUsed: [],
  metadata: {},
  createdAt
});

const analytics = (id: string, date: string, createdAt: string) => ({
  analyticsId: id,
  companyId: owner.companyId,
  applicationId: "app-1",
  date,
  metrics: [],
  aiSummary: "",
  status: "COMPLETED",
  createdAt,
  updatedAt: createdAt
});

/* ------------------------------------------------------------- bounded reads */

test("a page of activity logs no longer reads the whole company's history", async () => {
  // The defect Milestone 30 closes: `activity_logs` has no TTL and grows without
  // bound, yet page 1 used to read every log the company had ever written.
  const firestore = new CountingFirestore();

  for (let index = 0; index < 200; index += 1) {
    firestore.store.seed("activity_logs", `log-${index}`, activityLog(`log-${index}`, `2026-08-${String((index % 28) + 1).padStart(2, "0")}T00:00:00.000Z`));
  }

  const repository = new FirestoreActivityLogRepository(firestore as never);
  const result = await repository.listByCompany(owner.companyId, page);

  assert.equal(result.items.length, 10);
  assert.equal(result.total, 200, "total still counts every matching document");
  assert.equal(firestore.documentsRead, 10, "only the page itself is materialised");
});

test("a page of messages no longer reads the whole conversation", async () => {
  const firestore = new CountingFirestore();

  for (let index = 0; index < 120; index += 1) {
    const id = `msg-${String(index).padStart(3, "0")}`;
    firestore.store.seed("messages", id, message(id, `2026-08-08T00:${String(index % 60).padStart(2, "0")}:00.000Z`));
  }

  const repository = new FirestoreMessageRepository(firestore as never);
  const result = await repository.listByConversation(owner, "conv-1", page);

  assert.equal(result.items.length, 10);
  assert.equal(result.total, 120);
  assert.equal(firestore.documentsRead, 10);
});

test("conversation context reads only the recent window, not the whole conversation", async () => {
  const firestore = new CountingFirestore();

  for (let index = 0; index < 100; index += 1) {
    const id = `msg-${String(index).padStart(3, "0")}`;
    firestore.store.seed("messages", id, message(id, `2026-08-08T00:00:${String(index % 60).padStart(2, "0")}.000Z`));
  }

  const repository = new FirestoreMessageRepository(firestore as never);
  const recent = await repository.listRecentByConversation(owner, "conv-1", 20);

  assert.equal(recent.length, 20);
  assert.equal(firestore.documentsRead, 20, "the M19 context window is fetched, not sliced out of everything");
});

/* ------------------------------------------------------- ordering equivalence */

test("the newest messages come back oldest-first, as the model must receive them", async () => {
  const firestore = new FakeFirestore();

  for (let index = 0; index < 10; index += 1) {
    const id = `msg-${index}`;
    firestore.seed("messages", id, message(id, `2026-08-08T00:00:0${index}.000Z`));
  }

  const recent = await new FirestoreMessageRepository(firestore as never).listRecentByConversation(owner, "conv-1", 3);

  assert.deepEqual(recent.map((entry) => entry.messageId), ["msg-7", "msg-8", "msg-9"]);
});

test("conversations order by lastMessageAt descending, breaking ties on conversationId ascending", async () => {
  // Decision D5: the one mixed-direction ordering in the codebase, which is why
  // it is declared explicitly in firestore.indexes.json.
  const firestore = new FakeFirestore();

  firestore.seed("conversations", "conv-c", conversation("conv-c", "2026-08-08T10:00:00.000Z"));
  firestore.seed("conversations", "conv-a", conversation("conv-a", "2026-08-08T10:00:00.000Z"));
  firestore.seed("conversations", "conv-b", conversation("conv-b", "2026-08-09T10:00:00.000Z"));

  const result = await new FirestoreConversationRepository(firestore as never).listByOwner(owner, {
    ...page,
    applicationId: "app-1"
  });

  assert.deepEqual(result.items.map((entry) => entry.conversationId), ["conv-b", "conv-a", "conv-c"]);
});

test("a soft-deleted conversation is excluded by Firestore, not after the fact", async () => {
  const firestore = new FakeFirestore();

  firestore.seed("conversations", "conv-a", conversation("conv-a", "2026-08-08T10:00:00.000Z"));
  firestore.seed("conversations", "conv-b", conversation("conv-b", "2026-08-09T10:00:00.000Z", "ARCHIVED"));
  firestore.seed("conversations", "conv-c", conversation("conv-c", "2026-08-10T10:00:00.000Z", "DELETED"));

  const result = await new FirestoreConversationRepository(firestore as never).listByOwner(owner, {
    ...page,
    applicationId: "app-1"
  });

  assert.deepEqual(result.items.map((entry) => entry.conversationId), ["conv-b", "conv-a"]);
  // An ARCHIVED conversation stays readable; a DELETED one is invisible — and
  // `total` must agree, or the last page would be short.
  assert.equal(result.total, 2);
});

test("ties break on the document id, so a page boundary cannot repeat or skip a document", async () => {
  const firestore = new FakeFirestore();

  for (const id of ["log-a", "log-b", "log-c", "log-d"]) {
    firestore.seed("activity_logs", id, activityLog(id, "2026-08-08T00:00:00.000Z"));
  }

  const repository = new FirestoreActivityLogRepository(firestore as never);
  const first = await repository.listByCompany(owner.companyId, { page: 1, limit: 2 });
  const second = await repository.listByCompany(owner.companyId, { page: 2, limit: 2 });

  // Newest first with identical timestamps means descending id order.
  assert.deepEqual(first.items.map((entry) => entry.activityLogId), ["log-d", "log-c"]);
  assert.deepEqual(second.items.map((entry) => entry.activityLogId), ["log-b", "log-a"]);
});

test("analytics order by date then createdAt, both descending", async () => {
  const firestore = new FakeFirestore();

  firestore.seed("analytics", "ana-1", analytics("ana-1", "2026-08-08", "2026-08-08T01:00:00.000Z"));
  firestore.seed("analytics", "ana-2", analytics("ana-2", "2026-08-08", "2026-08-08T02:00:00.000Z"));
  firestore.seed("analytics", "ana-3", analytics("ana-3", "2026-08-09", "2026-08-09T00:00:00.000Z"));

  const result = await new FirestoreAnalyticsRepository(firestore as never).listByCompany(owner.companyId, page);

  assert.deepEqual(result.items.map((entry) => entry.analyticsId), ["ana-3", "ana-2", "ana-1"]);
});

/* -------------------------------------------------------------- count() rules */

test("unreadCount is independent of the isRead filter", async () => {
  // The reason the second count() exists: a bell badge must read the same on the
  // read tab and the unread tab, so it cannot be derived from the filtered total.
  const firestore = new FakeFirestore();

  firestore.seed("notifications", "ntf-1", notification("ntf-1", "2026-08-08T01:00:00.000Z", false));
  firestore.seed("notifications", "ntf-2", notification("ntf-2", "2026-08-08T02:00:00.000Z", false));
  firestore.seed("notifications", "ntf-3", notification("ntf-3", "2026-08-08T03:00:00.000Z", true));

  const repository = new FirestoreNotificationRepository(firestore as never);

  const all = await repository.listByOwner(owner, page);
  const read = await repository.listByOwner(owner, { ...page, isRead: true });
  const unread = await repository.listByOwner(owner, { ...page, isRead: false });

  assert.equal(all.total, 3);
  assert.equal(read.total, 1);
  assert.equal(unread.total, 2);

  for (const result of [all, read, unread]) {
    assert.equal(result.unreadCount, 2, "unreadCount is the owner's, not the page's");
  }
});

test("total counts the filtered set, ignoring the page window", async () => {
  const firestore = new FakeFirestore();

  for (let index = 0; index < 25; index += 1) {
    const id = `ntf-${String(index).padStart(2, "0")}`;
    firestore.seed("notifications", id, notification(id, `2026-08-08T00:00:${String(index).padStart(2, "0")}.000Z`, index % 2 === 0));
  }

  const result = await new FirestoreNotificationRepository(firestore as never).listByOwner(owner, {
    page: 2,
    limit: 10,
    isRead: true
  });

  assert.equal(result.total, 13);
  assert.equal(result.items.length, 3, "page 2 of 13 read notifications holds the remaining 3");
});

/* --------------------------------------------------------- D1: missing fields */

test("a document missing its ordering field is excluded rather than crashing the listing", async () => {
  // Decision D1. Before the pushdown, a document without `date` reached
  // `date.localeCompare` and threw — one malformed document produced a 500 for
  // the whole company. Firestore simply omits it, which is strictly better.
  const firestore = new FakeFirestore();

  firestore.seed("analytics", "ana-1", analytics("ana-1", "2026-08-08", "2026-08-08T00:00:00.000Z"));
  firestore.seed("analytics", "ana-legacy", {
    analyticsId: "ana-legacy",
    companyId: owner.companyId,
    chartId: "chart-1",
    sections: []
  });

  const result = await new FirestoreAnalyticsRepository(firestore as never).listByCompany(owner.companyId, page);

  assert.deepEqual(result.items.map((entry) => entry.analyticsId), ["ana-1"]);
  assert.equal(result.total, 2, "count() is unordered, so it still sees every matching document");
});

/* ----------------------------------------------------------- tenant isolation */

test("pushdown keeps every listing scoped to its owner", async () => {
  const firestore = new FakeFirestore();

  firestore.seed("notifications", "mine", notification("mine", "2026-08-08T01:00:00.000Z", false));
  firestore.seed("notifications", "other-user", {
    ...notification("other-user", "2026-08-08T02:00:00.000Z", false),
    userId: "usr-2"
  });
  firestore.seed("notifications", "other-company", {
    ...notification("other-company", "2026-08-08T03:00:00.000Z", false),
    companyId: "cmp-2"
  });

  const result = await new FirestoreNotificationRepository(firestore as never).listByOwner(owner, page);

  assert.deepEqual(result.items.map((entry) => entry.notificationId), ["mine"]);
  assert.equal(result.total, 1);
  assert.equal(result.unreadCount, 1, "another tenant's unread notifications never reach this badge");
});

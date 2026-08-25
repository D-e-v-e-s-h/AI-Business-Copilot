import assert from "node:assert/strict";
import test from "node:test";

import { FirestoreConversationRepository } from "../src/infrastructure/firestore/repository/conversation.repository.js";
import { aConversation } from "./helpers/chat-store.js";
import { FakeFirestore } from "./helpers/firestore.js";

const owner = { companyId: "company-1", userId: "user-1" };

const buildRepository = (seed: ReturnType<typeof aConversation>[] = []) => {
  const firestore = new FakeFirestore();

  for (const conversation of seed) {
    firestore.seed("conversations", conversation.conversationId, { ...conversation });
  }

  return { firestore, repository: new FirestoreConversationRepository(firestore) };
};

test("save writes the whole document to the conversations collection", async () => {
  const { firestore, repository } = buildRepository();

  await repository.save(aConversation({ conversationId: "conv-1" }));

  assert.equal(firestore.count("conversations"), 1);
  assert.equal(firestore.documents("conversations")[0]!.conversationId, "conv-1");
});

test("save is an upsert — a status change replaces the stored document", async () => {
  const { firestore, repository } = buildRepository([aConversation({ conversationId: "conv-1" })]);

  await repository.save(aConversation({ conversationId: "conv-1", status: "ARCHIVED" }));

  assert.equal(firestore.count("conversations"), 1);
  assert.equal(firestore.documents("conversations")[0]!.status, "ARCHIVED");
});

test("findById returns a conversation to its owner", async () => {
  const { repository } = buildRepository([aConversation({ conversationId: "conv-1" })]);

  const conversation = await repository.findById(owner, "conv-1");

  assert.equal(conversation?.conversationId, "conv-1");
});

test("findById returns null for another user in the same company", async () => {
  const { repository } = buildRepository([aConversation({ conversationId: "conv-1", userId: "user-2" })]);

  assert.equal(await repository.findById(owner, "conv-1"), null);
});

test("findById returns null for another company", async () => {
  const { repository } = buildRepository([aConversation({ conversationId: "conv-1", companyId: "company-2" })]);

  assert.equal(await repository.findById(owner, "conv-1"), null);
});

test("findById returns null for a missing id and for a soft-deleted conversation", async () => {
  const { repository } = buildRepository([aConversation({ conversationId: "conv-1", status: "DELETED" })]);

  assert.equal(await repository.findById(owner, "conv-1"), null);
  assert.equal(await repository.findById(owner, "nope"), null);
});

test("findById still returns an archived conversation", async () => {
  const { repository } = buildRepository([aConversation({ conversationId: "conv-1", status: "ARCHIVED" })]);

  assert.equal((await repository.findById(owner, "conv-1"))?.status, "ARCHIVED");
});

test("listByOwner returns only the caller's own, non-deleted conversations", async () => {
  const { repository } = buildRepository([
    aConversation({ conversationId: "mine-1" }),
    aConversation({ conversationId: "mine-deleted", status: "DELETED" }),
    aConversation({ conversationId: "other-user", userId: "user-2" }),
    aConversation({ conversationId: "other-company", companyId: "company-2" }),
    aConversation({ conversationId: "other-application", applicationId: "app-2" })
  ]);

  const result = await repository.listByOwner(owner, { applicationId: "app-1", page: 1, limit: 20 });

  assert.deepEqual(
    result.items.map((conversation) => conversation.conversationId),
    ["mine-1"]
  );
  assert.equal(result.total, 1);
});

test("listByOwner orders by lastMessageAt, most recent activity first", async () => {
  const { repository } = buildRepository([
    aConversation({ conversationId: "old", lastMessageAt: "2026-08-19T08:00:00.000Z" }),
    aConversation({ conversationId: "newest", lastMessageAt: "2026-08-21T08:00:00.000Z" }),
    aConversation({ conversationId: "middle", lastMessageAt: "2026-08-20T08:00:00.000Z" })
  ]);

  const result = await repository.listByOwner(owner, { applicationId: "app-1", page: 1, limit: 20 });

  assert.deepEqual(
    result.items.map((conversation) => conversation.conversationId),
    ["newest", "middle", "old"]
  );
});

test("listByOwner paginates and reports the unpaginated total", async () => {
  const seed = Array.from({ length: 25 }, (_, index) =>
    aConversation({
      conversationId: `conv-${String(index).padStart(2, "0")}`,
      lastMessageAt: `2026-08-20T10:${String(index).padStart(2, "0")}:00.000Z`
    })
  );
  const { repository } = buildRepository(seed);

  const firstPage = await repository.listByOwner(owner, { applicationId: "app-1", page: 1, limit: 10 });
  const lastPage = await repository.listByOwner(owner, { applicationId: "app-1", page: 3, limit: 10 });
  const beyond = await repository.listByOwner(owner, { applicationId: "app-1", page: 4, limit: 10 });

  assert.equal(firstPage.items.length, 10);
  assert.equal(firstPage.total, 25);
  assert.equal(firstPage.items[0]!.conversationId, "conv-24");
  assert.equal(lastPage.items.length, 5);
  assert.equal(lastPage.items.at(-1)!.conversationId, "conv-00");
  assert.equal(beyond.items.length, 0);
  assert.equal(beyond.total, 25);
});

test("conversations with the same lastMessageAt keep a stable page order", async () => {
  const sameInstant = "2026-08-20T10:00:00.000Z";
  const { repository } = buildRepository([
    aConversation({ conversationId: "b", lastMessageAt: sameInstant }),
    aConversation({ conversationId: "a", lastMessageAt: sameInstant }),
    aConversation({ conversationId: "c", lastMessageAt: sameInstant })
  ]);

  const page1 = await repository.listByOwner(owner, { applicationId: "app-1", page: 1, limit: 2 });
  const page2 = await repository.listByOwner(owner, { applicationId: "app-1", page: 2, limit: 2 });

  assert.deepEqual(page1.items.map((item) => item.conversationId), ["a", "b"]);
  assert.deepEqual(page2.items.map((item) => item.conversationId), ["c"]);
});

test("listByOwner is scoped to one application", async () => {
  const { repository } = buildRepository([
    aConversation({ conversationId: "in-app-1", applicationId: "app-1" }),
    aConversation({ conversationId: "in-app-2", applicationId: "app-2" }),
    aConversation({ conversationId: "also-app-2", applicationId: "app-2" })
  ]);

  const first = await repository.listByOwner(owner, { applicationId: "app-1", page: 1, limit: 20 });
  const second = await repository.listByOwner(owner, { applicationId: "app-2", page: 1, limit: 20 });

  assert.deepEqual(first.items.map((item) => item.conversationId), ["in-app-1"]);
  assert.equal(first.total, 1);
  assert.equal(second.total, 2);
  assert.equal(
    second.items.every((item) => item.applicationId === "app-2"),
    true
  );
});

test("listByOwner keeps lastMessageAt DESC ordering after the application filter", async () => {
  const { repository } = buildRepository([
    aConversation({ conversationId: "old", lastMessageAt: "2026-08-19T08:00:00.000Z" }),
    aConversation({ conversationId: "other-app", applicationId: "app-2", lastMessageAt: "2026-08-25T08:00:00.000Z" }),
    aConversation({ conversationId: "newest", lastMessageAt: "2026-08-21T08:00:00.000Z" }),
    aConversation({ conversationId: "middle", lastMessageAt: "2026-08-20T08:00:00.000Z" })
  ]);

  const result = await repository.listByOwner(owner, { applicationId: "app-1", page: 1, limit: 20 });

  assert.deepEqual(result.items.map((item) => item.conversationId), ["newest", "middle", "old"]);
});

test("an unknown applicationId returns an empty page rather than everything", async () => {
  const { repository } = buildRepository([aConversation({ conversationId: "conv-1" })]);

  const result = await repository.listByOwner(owner, { applicationId: "app-missing", page: 1, limit: 20 });

  assert.deepEqual(result.items, []);
  assert.equal(result.total, 0);
});

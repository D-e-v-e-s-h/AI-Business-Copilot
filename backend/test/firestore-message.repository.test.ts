import assert from "node:assert/strict";
import test from "node:test";

import { FirestoreMessageRepository } from "../src/infrastructure/firestore/repository/message.repository.js";
import { aMessage } from "./helpers/chat-store.js";
import { FakeFirestore } from "./helpers/firestore.js";

const owner = { companyId: "company-1", userId: "user-1" };

const buildRepository = (seed: ReturnType<typeof aMessage>[] = []) => {
  const firestore = new FakeFirestore();

  for (const message of seed) {
    firestore.seed("messages", message.messageId, { ...message });
  }

  return { firestore, repository: new FirestoreMessageRepository(firestore) };
};

const at = (seconds: number, overrides: Parameters<typeof aMessage>[0] = {}) =>
  aMessage({
    messageId: `m-${String(seconds).padStart(2, "0")}`,
    createdAt: `2026-08-20T10:00:${String(seconds).padStart(2, "0")}.000Z`,
    ...overrides
  });

test("save writes the whole document to the messages collection", async () => {
  const { firestore, repository } = buildRepository();

  await repository.save(aMessage({ messageId: "msg-1" }));

  assert.equal(firestore.count("messages"), 1);
  assert.equal(firestore.documents("messages")[0]!.messageId, "msg-1");
});

test("findById returns a message to its owner", async () => {
  const { repository } = buildRepository([aMessage({ messageId: "msg-1" })]);

  assert.equal((await repository.findById(owner, "msg-1"))?.messageId, "msg-1");
});

test("findById returns null for another user, another company, or a missing id", async () => {
  const { repository } = buildRepository([
    aMessage({ messageId: "other-user", userId: "user-2" }),
    aMessage({ messageId: "other-company", companyId: "company-2" })
  ]);

  assert.equal(await repository.findById(owner, "other-user"), null);
  assert.equal(await repository.findById(owner, "other-company"), null);
  assert.equal(await repository.findById(owner, "nope"), null);
});

test("listByConversation returns that conversation's messages chronologically", async () => {
  const { repository } = buildRepository([at(2), at(0), at(1)]);

  const result = await repository.listByConversation(owner, "conv-1", { page: 1, limit: 20 });

  assert.deepEqual(result.items.map((message) => message.messageId), ["m-00", "m-01", "m-02"]);
  assert.equal(result.total, 3);
});

test("listByConversation never returns another conversation's or another owner's messages", async () => {
  const { repository } = buildRepository([
    at(0),
    at(1, { messageId: "other-conversation", conversationId: "conv-2" }),
    at(2, { messageId: "other-user", userId: "user-2" }),
    at(3, { messageId: "other-company", companyId: "company-2" })
  ]);

  const result = await repository.listByConversation(owner, "conv-1", { page: 1, limit: 20 });

  assert.deepEqual(result.items.map((message) => message.messageId), ["m-00"]);
  assert.equal(result.total, 1);
});

test("listByConversation paginates oldest-first and reports the unpaginated total", async () => {
  const { repository } = buildRepository(Array.from({ length: 25 }, (_, index) => at(index)));

  const firstPage = await repository.listByConversation(owner, "conv-1", { page: 1, limit: 10 });
  const lastPage = await repository.listByConversation(owner, "conv-1", { page: 3, limit: 10 });

  assert.equal(firstPage.items[0]!.messageId, "m-00");
  assert.equal(firstPage.items.length, 10);
  assert.equal(firstPage.total, 25);
  assert.equal(lastPage.items.length, 5);
  assert.equal(lastPage.items.at(-1)!.messageId, "m-24");
});

test("listRecentByConversation returns the newest N, still oldest-first", async () => {
  const { repository } = buildRepository(Array.from({ length: 25 }, (_, index) => at(index)));

  const recent = await repository.listRecentByConversation(owner, "conv-1", 3);

  assert.deepEqual(recent.map((message) => message.messageId), ["m-22", "m-23", "m-24"]);
});

test("listRecentByConversation returns everything when the conversation is shorter than the limit", async () => {
  const { repository } = buildRepository([at(0), at(1)]);

  const recent = await repository.listRecentByConversation(owner, "conv-1", 20);

  assert.deepEqual(recent.map((message) => message.messageId), ["m-00", "m-01"]);
});

test("listRecentByConversation is ownership-scoped like every other read", async () => {
  const { repository } = buildRepository([at(0, { userId: "user-2" })]);

  assert.deepEqual(await repository.listRecentByConversation(owner, "conv-1", 20), []);
});

test("messages sharing a createdAt come back in a stable order", async () => {
  const sameInstant = "2026-08-20T10:00:00.000Z";
  const { repository } = buildRepository([
    aMessage({ messageId: "m-b", createdAt: sameInstant }),
    aMessage({ messageId: "m-a", createdAt: sameInstant })
  ]);

  const result = await repository.listByConversation(owner, "conv-1", { page: 1, limit: 20 });

  assert.deepEqual(result.items.map((message) => message.messageId), ["m-a", "m-b"]);
});

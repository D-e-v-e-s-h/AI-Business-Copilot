import assert from "node:assert/strict";
import test from "node:test";

import type { Conversation } from "../src/modules/chat/conversation/domain/entities/conversation.entity.js";
import { ArchiveConversationUseCase } from "../src/modules/chat/conversation/usecase/archive-conversation.usecase.js";
import { DeleteConversationUseCase } from "../src/modules/chat/conversation/usecase/delete-conversation.usecase.js";
import { GetConversationUseCase } from "../src/modules/chat/conversation/usecase/get-conversation.usecase.js";
import { ListConversationsUseCase } from "../src/modules/chat/conversation/usecase/list-conversations.usecase.js";
import { UpdateConversationUseCase } from "../src/modules/chat/conversation/usecase/update-conversation.usecase.js";
import { InMemoryConversationRepository, aConversation } from "./helpers/chat-store.js";

const owner = { companyId: "company-1", userId: "user-1" };

const build = (seed: Conversation[] = []) => {
  const repository = new InMemoryConversationRepository(seed);
  const getConversation = new GetConversationUseCase(repository);

  return {
    repository,
    getConversation,
    listConversations: new ListConversationsUseCase(repository),
    updateConversation: new UpdateConversationUseCase(getConversation, repository),
    archiveConversation: new ArchiveConversationUseCase(getConversation, repository),
    deleteConversation: new DeleteConversationUseCase(getConversation, repository)
  };
};

const expect404 = async (run: () => Promise<unknown>): Promise<void> => {
  await assert.rejects(run, (error: unknown) => {
    assert.equal((error as { statusCode?: number }).statusCode, 404);
    assert.equal((error as { code?: string }).code, "NOT_FOUND");
    return true;
  });
};

test("getConversation returns the caller's own conversation", async () => {
  const { getConversation } = build([aConversation({ conversationId: "conv-1" })]);

  assert.equal((await getConversation.execute(owner, "conv-1")).conversationId, "conv-1");
});

test("getConversation is a 404 for a missing, foreign, or soft-deleted conversation", async () => {
  const { getConversation } = build([
    aConversation({ conversationId: "other-user", userId: "user-2" }),
    aConversation({ conversationId: "other-company", companyId: "company-2" }),
    aConversation({ conversationId: "deleted", status: "DELETED" })
  ]);

  await expect404(() => getConversation.execute(owner, "missing"));
  await expect404(() => getConversation.execute(owner, "other-user"));
  await expect404(() => getConversation.execute(owner, "other-company"));
  await expect404(() => getConversation.execute(owner, "deleted"));
});

test("listConversations returns the caller's conversations with pagination metadata", async () => {
  const { listConversations } = build(
    Array.from({ length: 25 }, (_, index) =>
      aConversation({
        conversationId: `conv-${String(index).padStart(2, "0")}`,
        lastMessageAt: `2026-08-20T10:${String(index).padStart(2, "0")}:00.000Z`
      })
    )
  );

  const result = await listConversations.execute({ ...owner, applicationId: "app-1", page: 2, limit: 10 });

  assert.equal(result.items.length, 10);
  assert.equal(result.page, 2);
  assert.equal(result.limit, 10);
  assert.equal(result.total, 25);
  assert.equal(result.totalPages, 3);
});

test("listConversations never returns another user's or a deleted conversation", async () => {
  const { listConversations } = build([
    aConversation({ conversationId: "mine" }),
    aConversation({ conversationId: "theirs", userId: "user-2" }),
    aConversation({ conversationId: "gone", status: "DELETED" })
  ]);

  const result = await listConversations.execute({ ...owner, applicationId: "app-1", page: 1, limit: 20 });

  assert.deepEqual(result.items.map((item) => item.conversationId), ["mine"]);
  assert.equal(result.total, 1);
});

test("listConversations is scoped to one application", async () => {
  const { listConversations } = build([
    aConversation({ conversationId: "in-app-1", applicationId: "app-1" }),
    aConversation({ conversationId: "in-app-2", applicationId: "app-2" })
  ]);

  const first = await listConversations.execute({ ...owner, applicationId: "app-1", page: 1, limit: 20 });
  const second = await listConversations.execute({ ...owner, applicationId: "app-2", page: 1, limit: 20 });

  assert.deepEqual(first.items.map((item) => item.conversationId), ["in-app-1"]);
  assert.equal(first.total, 1);
  assert.deepEqual(second.items.map((item) => item.conversationId), ["in-app-2"]);
  assert.equal(second.total, 1);
});

test("listConversations keeps lastMessageAt DESC ordering within the filtered application", async () => {
  const { listConversations } = build([
    aConversation({ conversationId: "old", lastMessageAt: "2026-08-19T08:00:00.000Z" }),
    aConversation({ conversationId: "newest", lastMessageAt: "2026-08-21T08:00:00.000Z" }),
    aConversation({ conversationId: "other-app", applicationId: "app-2", lastMessageAt: "2026-08-22T08:00:00.000Z" }),
    aConversation({ conversationId: "middle", lastMessageAt: "2026-08-20T08:00:00.000Z" })
  ]);

  const result = await listConversations.execute({ ...owner, applicationId: "app-1", page: 1, limit: 20 });

  assert.deepEqual(result.items.map((item) => item.conversationId), ["newest", "middle", "old"]);
});

test("updateConversation renames without touching lastMessageAt", async () => {
  const { updateConversation, repository } = build([
    aConversation({ conversationId: "conv-1", title: "Old", lastMessageAt: "2026-08-20T10:00:00.000Z" })
  ]);

  const updated = await updateConversation.execute({ owner, conversationId: "conv-1", title: "Quarterly stock review" });

  assert.equal(updated.title, "Quarterly stock review");
  assert.equal(updated.lastMessageAt, "2026-08-20T10:00:00.000Z", "renaming is not conversation activity");
  assert.ok(updated.updatedAt > "2026-08-20T10:00:00.000Z");
  assert.equal(repository.all()[0]!.title, "Quarterly stock review");
});

test("updateConversation is a 404 for another user's conversation, and leaves it untouched", async () => {
  const { updateConversation, repository } = build([aConversation({ conversationId: "conv-1", userId: "user-2", title: "Theirs" })]);

  await expect404(() => updateConversation.execute({ owner, conversationId: "conv-1", title: "Hijacked" }));
  assert.equal(repository.all()[0]!.title, "Theirs");
});

test("archiveConversation sets ARCHIVED and leaves the conversation readable", async () => {
  const { archiveConversation, getConversation } = build([aConversation({ conversationId: "conv-1" })]);

  const archived = await archiveConversation.execute(owner, "conv-1");

  assert.equal(archived.status, "ARCHIVED");
  assert.equal((await getConversation.execute(owner, "conv-1")).status, "ARCHIVED");
});

test("an archived conversation still appears in the listing", async () => {
  const { archiveConversation, listConversations } = build([aConversation({ conversationId: "conv-1" })]);

  await archiveConversation.execute(owner, "conv-1");

  const result = await listConversations.execute({ ...owner, applicationId: "app-1", page: 1, limit: 20 });

  assert.equal(result.total, 1);
  assert.equal(result.items[0]!.status, "ARCHIVED");
});

test("archiving an already archived conversation succeeds and stays ARCHIVED", async () => {
  const { archiveConversation } = build([aConversation({ conversationId: "conv-1", status: "ARCHIVED" })]);

  assert.equal((await archiveConversation.execute(owner, "conv-1")).status, "ARCHIVED");
});

test("archiveConversation is a 404 for another user's conversation", async () => {
  const { archiveConversation, repository } = build([aConversation({ conversationId: "conv-1", userId: "user-2" })]);

  await expect404(() => archiveConversation.execute(owner, "conv-1"));
  assert.equal(repository.all()[0]!.status, "ACTIVE");
});

test("deleteConversation soft-deletes: the document survives but is no longer readable", async () => {
  const { deleteConversation, getConversation, listConversations, repository } = build([
    aConversation({ conversationId: "conv-1" })
  ]);

  const deleted = await deleteConversation.execute(owner, "conv-1");

  assert.equal(deleted.status, "DELETED");
  assert.equal(repository.all().length, 1, "the document is kept — Firestore is the permanent source of truth");
  await expect404(() => getConversation.execute(owner, "conv-1"));
  assert.equal((await listConversations.execute({ ...owner, applicationId: "app-1", page: 1, limit: 20 })).total, 0);
});

test("deleting an already deleted conversation is a 404", async () => {
  const { deleteConversation } = build([aConversation({ conversationId: "conv-1", status: "DELETED" })]);

  await expect404(() => deleteConversation.execute(owner, "conv-1"));
});

test("deleteConversation is a 404 for another user's conversation, and leaves it active", async () => {
  const { deleteConversation, repository } = build([aConversation({ conversationId: "conv-1", userId: "user-2" })]);

  await expect404(() => deleteConversation.execute(owner, "conv-1"));
  assert.equal(repository.all()[0]!.status, "ACTIVE");
});

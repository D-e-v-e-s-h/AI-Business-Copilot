import assert from "node:assert/strict";
import test from "node:test";

import type { Conversation } from "../src/modules/chat/conversation/domain/entities/conversation.entity.js";
import { GetConversationUseCase } from "../src/modules/chat/conversation/usecase/get-conversation.usecase.js";
import type { Message } from "../src/modules/chat/message/domain/entities/message.entity.js";
import { GetMessageUseCase } from "../src/modules/chat/message/usecase/get-message.usecase.js";
import { ListConversationMessagesUseCase } from "../src/modules/chat/message/usecase/list-conversation-messages.usecase.js";
import {
  InMemoryConversationRepository,
  InMemoryMessageRepository,
  aConversation,
  aMessage
} from "./helpers/chat-store.js";

const owner = { companyId: "company-1", userId: "user-1" };

const build = (conversations: Conversation[] = [aConversation()], messages: Message[] = []) => {
  const conversationRepository = new InMemoryConversationRepository(conversations);
  const messageRepository = new InMemoryMessageRepository(messages);
  const getConversation = new GetConversationUseCase(conversationRepository);

  return {
    listMessages: new ListConversationMessagesUseCase(getConversation, messageRepository),
    getMessage: new GetMessageUseCase(getConversation, messageRepository)
  };
};

const at = (seconds: number, overrides: Partial<Message> = {}): Message =>
  aMessage({
    messageId: `m-${String(seconds).padStart(2, "0")}`,
    createdAt: `2026-08-20T10:00:${String(seconds).padStart(2, "0")}.000Z`,
    ...overrides
  });

const expect404 = async (run: () => Promise<unknown>): Promise<void> => {
  await assert.rejects(run, (error: unknown) => {
    assert.equal((error as { statusCode?: number }).statusCode, 404);
    assert.equal((error as { code?: string }).code, "NOT_FOUND");
    return true;
  });
};

test("listMessages returns a conversation's history chronologically with pagination metadata", async () => {
  const { listMessages } = build([aConversation()], Array.from({ length: 25 }, (_, index) => at(index)));

  const result = await listMessages.execute({ ...owner, conversationId: "conv-1", page: 1, limit: 10 });

  assert.equal(result.items[0]!.messageId, "m-00");
  assert.equal(result.items.at(-1)!.messageId, "m-09");
  assert.equal(result.page, 1);
  assert.equal(result.limit, 10);
  assert.equal(result.total, 25);
  assert.equal(result.totalPages, 3);
});

test("listMessages is a 404 for another user's conversation", async () => {
  const { listMessages } = build([aConversation({ userId: "user-2" })], [at(0, { userId: "user-2" })]);

  await expect404(() => listMessages.execute({ ...owner, conversationId: "conv-1", page: 1, limit: 20 }));
});

test("listMessages is a 404 for a soft-deleted conversation, so its history is unreachable", async () => {
  const { listMessages } = build([aConversation({ status: "DELETED" })], [at(0)]);

  await expect404(() => listMessages.execute({ ...owner, conversationId: "conv-1", page: 1, limit: 20 }));
});

test("listMessages still works for an archived conversation", async () => {
  const { listMessages } = build([aConversation({ status: "ARCHIVED" })], [at(0)]);

  const result = await listMessages.execute({ ...owner, conversationId: "conv-1", page: 1, limit: 20 });

  assert.equal(result.total, 1);
});

test("getMessage returns the caller's own message", async () => {
  const { getMessage } = build([aConversation()], [at(0)]);

  assert.equal((await getMessage.execute(owner, "m-00")).messageId, "m-00");
});

test("getMessage is a 404 for a missing message and for another user's message", async () => {
  const { getMessage } = build([aConversation()], [at(0, { messageId: "theirs", userId: "user-2" })]);

  await expect404(() => getMessage.execute(owner, "nope"));
  await expect404(() => getMessage.execute(owner, "theirs"));
});

test("getMessage is a 404 once its conversation is soft-deleted, so a soft delete is not cosmetic", async () => {
  const { getMessage } = build([aConversation({ status: "DELETED" })], [at(0)]);

  await expect404(() => getMessage.execute(owner, "m-00"));
});

test("a deleted conversation and a missing message are indistinguishable to the caller", async () => {
  const { getMessage } = build([aConversation({ status: "DELETED" })], [at(0)]);

  const deletedError = await getMessage.execute(owner, "m-00").catch((error: Error) => error);
  const missingError = await getMessage.execute(owner, "nope").catch((error: Error) => error);

  assert.equal(deletedError.message, missingError.message);
});

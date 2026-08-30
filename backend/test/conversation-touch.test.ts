import assert from "node:assert/strict";
import test from "node:test";

import { FirestoreConversationRepository } from "../src/infrastructure/firestore/repository/conversation.repository.js";
import { SendChatMessageUseCase } from "../src/modules/chat/usecase/send-chat-message.usecase.js";
import type { Conversation } from "../src/modules/chat/conversation/domain/entities/conversation.entity.js";
import type { GraphState } from "../src/modules/ai/graph/domain/types/graph-state.js";
import { InMemoryConversationRepository, InMemoryMessageRepository } from "./helpers/chat-store.js";
import { FakeFirestore } from "./helpers/firestore.js";

/**
 * Milestone 35 (D4) — the narrow conversation write.
 *
 * A chat turn reads its conversation, then spends seconds to minutes in the
 * workflow before recording when the last message arrived. Writing the whole
 * document back at that point replayed a snapshot taken before the turn began,
 * so a rename or an archive that landed meanwhile was silently reverted.
 *
 * The approved fix is a field-level update rather than a transaction: narrowing
 * the write removes the conflict instead of detecting and retrying it.
 */

const conversation = (overrides: Partial<Conversation> = {}): Conversation => ({
  conversationId: "conv-1",
  companyId: "company-1",
  applicationId: "app-1",
  userId: "user-1",
  title: "Original title",
  status: "ACTIVE",
  lastMessageAt: "2026-08-30T10:00:00.000Z",
  createdAt: "2026-08-30T10:00:00.000Z",
  updatedAt: "2026-08-30T10:00:00.000Z",
  ...overrides
});

/* ------------------------------------------------------ the Firestore write */

test("touch writes only lastMessageAt and updatedAt, leaving every other field alone", async () => {
  const firestore = new FakeFirestore();
  firestore.seed("conversations", "conv-1", { ...conversation() });
  const repository = new FirestoreConversationRepository(firestore as never);

  await repository.touch("conv-1", "2026-08-30T12:00:00.000Z");

  const stored = await firestore.collection("conversations").doc("conv-1").get();
  const data = stored.data()!;

  assert.equal(data.lastMessageAt, "2026-08-30T12:00:00.000Z");
  assert.equal(data.updatedAt, "2026-08-30T12:00:00.000Z");
  assert.equal(data.title, "Original title");
  assert.equal(data.status, "ACTIVE");
  assert.equal(data.createdAt, "2026-08-30T10:00:00.000Z");
});

test("touch does not resurrect a conversation that is not there", async () => {
  const repository = new FirestoreConversationRepository(new FakeFirestore() as never);

  // Firestore rejects an update to a missing document, which is the wanted
  // behaviour: the caller has already resolved the conversation, so a missing
  // one is a real fault rather than something to silently recreate.
  await assert.rejects(() => repository.touch("missing", "2026-08-30T12:00:00.000Z"));
});

/* ------------------------------------------- the lost update it prevents */

test("a concurrent rename during a chat turn survives the turn's write", async () => {
  const conversations = new InMemoryConversationRepository([conversation()]);
  const messages = new InMemoryMessageRepository();

  const useCase = new SendChatMessageUseCase(
    { execute: async () => ({ applicationId: "app-1" }) } as never,
    {
      // The workflow is where the turn spends its time. A rename landing here
      // is exactly the race this milestone closes.
      execute: async (): Promise<GraphState> => {
        const current = await conversations.findById({ companyId: "company-1", userId: "user-1" }, "conv-1");
        await conversations.save({ ...current!, title: "Renamed mid-turn", updatedAt: "2026-08-30T11:00:00.000Z" });

        return { finalResponse: "Here you go.", selectedTools: [], intent: "NO_TOOL", retryCount: 0, toolExecutionFailed: false } as never;
      }
    } as never,
    conversations,
    messages
  );

  await useCase.execute({
    message: "hello",
    companyId: "company-1",
    applicationId: "app-1",
    userId: "user-1",
    conversationId: "conv-1"
  });

  const after = await conversations.findById({ companyId: "company-1", userId: "user-1" }, "conv-1");

  // Before Milestone 35 the turn wrote back its pre-workflow snapshot and this
  // read "Original title" — the rename silently lost.
  assert.equal(after?.title, "Renamed mid-turn");
  // And the turn's own field still lands.
  assert.notEqual(after?.lastMessageAt, "2026-08-30T10:00:00.000Z");
});

test("the turn still records lastMessageAt when nothing else changed", async () => {
  const conversations = new InMemoryConversationRepository([conversation()]);
  const messages = new InMemoryMessageRepository();

  const useCase = new SendChatMessageUseCase(
    { execute: async () => ({ applicationId: "app-1" }) } as never,
    {
      execute: async (): Promise<GraphState> =>
        ({ finalResponse: "Answer.", selectedTools: [], intent: "NO_TOOL", retryCount: 0, toolExecutionFailed: false }) as never
    } as never,
    conversations,
    messages
  );

  await useCase.execute({
    message: "hello",
    companyId: "company-1",
    applicationId: "app-1",
    userId: "user-1",
    conversationId: "conv-1"
  });

  const after = await conversations.findById({ companyId: "company-1", userId: "user-1" }, "conv-1");

  assert.ok(after);
  assert.ok(after!.lastMessageAt > "2026-08-30T10:00:00.000Z", "the turn must still advance lastMessageAt");
  assert.equal(after!.updatedAt, after!.lastMessageAt);
  assert.equal(after!.title, "Original title");
  assert.equal(after!.status, "ACTIVE");
});

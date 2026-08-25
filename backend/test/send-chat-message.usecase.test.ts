import assert from "node:assert/strict";
import test from "node:test";

import type { AiWorkflowInput } from "../src/modules/ai/graph/domain/ports/ai-workflow.js";
import type { GraphState } from "../src/modules/ai/graph/domain/types/graph-state.js";
import type { Conversation } from "../src/modules/chat/conversation/domain/entities/conversation.entity.js";
import { AI_MESSAGE_FAILURE_CONTENT } from "../src/modules/chat/domain/constants/chat.constants.js";
import type { AiWorkflowRunner } from "../src/modules/chat/domain/ports/ai-workflow-runner.js";
import type { ApplicationLookup } from "../src/modules/chat/domain/ports/application-lookup.js";
import type { Message } from "../src/modules/chat/message/domain/entities/message.entity.js";
import { SendChatMessageUseCase } from "../src/modules/chat/usecase/send-chat-message.usecase.js";
import { InMemoryConversationRepository, InMemoryMessageRepository, aConversation, aMessage } from "./helpers/chat-store.js";

const baseState: GraphState = {
  userMessage: "What is my order status?",
  conversationId: "conv-1",
  companyId: "company-1",
  applicationId: "app-1",
  userId: "user-1",
  conversationContext: [],
  intent: "NO_TOOL",
  selectedTools: [],
  toolParameters: {},
  missingParameters: [],
  toolResults: null,
  toolExecutionFailed: false,
  finalResponse: "Here is your answer.",
  retryCount: 0,
  errors: []
};

const fakeApplicationLookup = (found = true): ApplicationLookup & { calls: Array<[string, string]> } => {
  const calls: Array<[string, string]> = [];

  return {
    calls,
    execute: async (companyId, applicationId) => {
      calls.push([companyId, applicationId]);

      if (!found) {
        const { AppError } = await import("../src/shared/errors/app-error.js");
        throw new AppError("Integration not found.", 404);
      }

      return { integrationId: applicationId };
    }
  };
};

const fakeWorkflowRunner = (
  run: (input: AiWorkflowInput) => Promise<GraphState>
): AiWorkflowRunner & { calls: AiWorkflowInput[] } => {
  const calls: AiWorkflowInput[] = [];

  return {
    calls,
    execute: async (input) => {
      calls.push(input);
      return run(input);
    }
  };
};

const buildUseCase = (
  options: {
    found?: boolean;
    run?: (input: AiWorkflowInput) => Promise<GraphState>;
    conversations?: Conversation[];
    messages?: Message[];
  } = {}
) => {
  const applicationLookup = fakeApplicationLookup(options.found ?? true);
  const workflowRunner = fakeWorkflowRunner(options.run ?? (async () => baseState));
  const conversationRepository = new InMemoryConversationRepository(options.conversations ?? []);
  const messageRepository = new InMemoryMessageRepository(options.messages ?? []);

  return {
    applicationLookup,
    workflowRunner,
    conversationRepository,
    messageRepository,
    useCase: new SendChatMessageUseCase(applicationLookup, workflowRunner, conversationRepository, messageRepository)
  };
};

const send = {
  message: "What is my order status?",
  companyId: "company-1",
  applicationId: "app-1",
  userId: "user-1"
};

test("a first message creates the conversation, persists both messages, and returns their ids", async () => {
  const { useCase, applicationLookup, conversationRepository, messageRepository } = buildUseCase();

  const result = await useCase.execute(send);

  assert.deepEqual(applicationLookup.calls, [["company-1", "app-1"]]);
  assert.equal(result.message, "Here is your answer.");

  const conversations = conversationRepository.all();
  assert.equal(conversations.length, 1);
  assert.equal(conversations[0]!.conversationId, result.conversationId);
  assert.equal(conversations[0]!.companyId, "company-1");
  assert.equal(conversations[0]!.applicationId, "app-1");
  assert.equal(conversations[0]!.userId, "user-1");
  assert.equal(conversations[0]!.status, "ACTIVE");
  assert.equal(conversations[0]!.title, "What is my order status?");

  const messages = messageRepository.all();
  assert.equal(messages.length, 2);

  const [user, ai] = messages;
  assert.equal(user!.senderType, "USER");
  assert.equal(user!.content, "What is my order status?");
  assert.equal(user!.contentType, "TEXT");
  assert.equal(user!.status, "COMPLETED");
  assert.equal(ai!.senderType, "AI");
  assert.equal(ai!.content, "Here is your answer.");
  assert.equal(ai!.contentType, "MARKDOWN");
  assert.equal(ai!.status, "COMPLETED");
  assert.equal(ai!.messageId, result.messageId);

  // Both messages carry the owner, so ownership-scoped queries reach them.
  for (const message of messages) {
    assert.equal(message.companyId, "company-1");
    assert.equal(message.userId, "user-1");
    assert.equal(message.applicationId, "app-1");
    assert.equal(message.conversationId, result.conversationId);
  }
});

test("the AI reply is always ordered strictly after the user message it answers", async () => {
  const { useCase, messageRepository } = buildUseCase();

  await useCase.execute(send);

  const [user, ai] = messageRepository.all();
  assert.ok(ai!.createdAt > user!.createdAt, "the AI message must not share a timestamp with the user message");
});

test("the conversation's lastMessageAt is advanced to the AI reply", async () => {
  const { useCase, conversationRepository, messageRepository } = buildUseCase();

  await useCase.execute(send);

  const conversation = conversationRepository.all()[0]!;
  const ai = messageRepository.all()[1]!;

  assert.equal(conversation.lastMessageAt, ai.createdAt);
  assert.equal(conversation.updatedAt, ai.createdAt);
});

test("a supplied conversationId continues that conversation instead of creating a new one", async () => {
  const existing = aConversation({ conversationId: "conv-1", title: "Earlier question" });
  const { useCase, conversationRepository, messageRepository } = buildUseCase({ conversations: [existing] });

  const result = await useCase.execute({ ...send, conversationId: "conv-1" });

  assert.equal(result.conversationId, "conv-1");
  assert.equal(conversationRepository.all().length, 1, "no second conversation may be created");
  // The title of an existing conversation is not regenerated from later messages.
  assert.equal(conversationRepository.all()[0]!.title, "Earlier question");
  assert.equal(messageRepository.all().length, 2);
});

test("prior messages are passed to the workflow as conversation context, oldest first, without the new one", async () => {
  const existing = aConversation({ conversationId: "conv-1" });
  const history = [
    aMessage({ messageId: "m-1", senderType: "USER", content: "How many orders?", createdAt: "2026-08-20T10:00:00.000Z" }),
    aMessage({ messageId: "m-2", senderType: "AI", content: "Three.", createdAt: "2026-08-20T10:00:01.000Z" })
  ];
  const { useCase, workflowRunner } = buildUseCase({ conversations: [existing], messages: history });

  await useCase.execute({ ...send, message: "And yesterday?", conversationId: "conv-1" });

  const input = workflowRunner.calls[0]!;
  assert.equal(input.conversationId, "conv-1");
  assert.deepEqual(input.conversationContext, [
    { senderType: "USER", content: "How many orders?" },
    { senderType: "AI", content: "Three." }
  ]);
  assert.equal(input.userMessage, "And yesterday?");
});

test("conversation context is capped at the 20 most recent messages", async () => {
  const existing = aConversation({ conversationId: "conv-1" });
  const history = Array.from({ length: 30 }, (_, index) =>
    aMessage({
      messageId: `m-${String(index).padStart(2, "0")}`,
      senderType: index % 2 === 0 ? "USER" : "AI",
      content: `message ${index}`,
      createdAt: `2026-08-20T10:00:${String(index).padStart(2, "0")}.000Z`
    })
  );
  const { useCase, workflowRunner } = buildUseCase({ conversations: [existing], messages: history });

  await useCase.execute({ ...send, conversationId: "conv-1" });

  const context = workflowRunner.calls[0]!.conversationContext;
  // 20 fetched, minus the just-saved user message that is already passed as userMessage.
  assert.equal(context.length, 19);
  assert.equal(context[0]!.content, "message 11");
  assert.equal(context.at(-1)!.content, "message 29");
});

test("an empty new conversation sends no context at all", async () => {
  const { useCase, workflowRunner } = buildUseCase();

  await useCase.execute(send);

  assert.deepEqual(workflowRunner.calls[0]!.conversationContext, []);
});

test("the selected tools are recorded on the AI message, but never the API response", async () => {
  const { useCase, messageRepository } = buildUseCase({
    run: async () => ({
      ...baseState,
      intent: "SINGLE_TOOL",
      selectedTools: [
        {
          toolId: "tool-low-stock",
          toolName: "getLowStockProducts",
          description: "d",
          endpoint: "/products/low-stock",
          method: "GET",
          parameters: [],
          keywords: [],
          applicationId: "app-1"
        }
      ],
      toolResults: { secretBusinessPayload: [1, 2, 3] }
    })
  });

  await useCase.execute(send);

  const ai = messageRepository.all()[1]!;
  assert.deepEqual(ai.toolsUsed, ["tool-low-stock"]);
  assert.equal(JSON.stringify(ai).includes("secretBusinessPayload"), false);
  assert.equal(ai.metadata.intent, "SINGLE_TOOL");
});

test("propagates a 404 from the application lookup without persisting anything", async () => {
  const { useCase, workflowRunner, conversationRepository, messageRepository } = buildUseCase({ found: false });

  await assert.rejects(
    () => useCase.execute({ ...send, applicationId: "missing-app" }),
    (error: unknown) => {
      assert.equal((error as { statusCode?: number }).statusCode, 404);
      return true;
    }
  );

  assert.equal(workflowRunner.calls.length, 0);
  assert.equal(conversationRepository.all().length, 0);
  assert.equal(messageRepository.all().length, 0);
});

test("another user's conversationId is a 404, and nothing is written to it", async () => {
  const foreign = aConversation({ conversationId: "conv-1", userId: "user-2" });
  const { useCase, workflowRunner, messageRepository } = buildUseCase({ conversations: [foreign] });

  await assert.rejects(
    () => useCase.execute({ ...send, conversationId: "conv-1" }),
    (error: unknown) => {
      assert.equal((error as { statusCode?: number }).statusCode, 404);
      return true;
    }
  );

  assert.equal(workflowRunner.calls.length, 0);
  assert.equal(messageRepository.all().length, 0);
});

test("a conversationId belonging to a different application is a 404", async () => {
  const other = aConversation({ conversationId: "conv-1", applicationId: "app-2" });
  const { useCase, messageRepository } = buildUseCase({ conversations: [other] });

  await assert.rejects(
    () => useCase.execute({ ...send, conversationId: "conv-1" }),
    (error: unknown) => {
      assert.equal((error as { statusCode?: number }).statusCode, 404);
      return true;
    }
  );
  assert.equal(messageRepository.all().length, 0);
});

test("a soft-deleted conversation cannot be continued", async () => {
  const deleted = aConversation({ conversationId: "conv-1", status: "DELETED" });
  const { useCase } = buildUseCase({ conversations: [deleted] });

  await assert.rejects(
    () => useCase.execute({ ...send, conversationId: "conv-1" }),
    (error: unknown) => {
      assert.equal((error as { statusCode?: number }).statusCode, 404);
      return true;
    }
  );
});

test("an archived conversation cannot be continued, and is not reactivated by the attempt", async () => {
  const archived = aConversation({ conversationId: "conv-1", status: "ARCHIVED" });
  const { useCase, workflowRunner, conversationRepository, messageRepository } = buildUseCase({ conversations: [archived] });

  await assert.rejects(
    () => useCase.execute({ ...send, conversationId: "conv-1" }),
    (error: unknown) => {
      assert.equal((error as { statusCode?: number }).statusCode, 404);
      assert.equal((error as { code?: string }).code, "NOT_FOUND");
      return true;
    }
  );

  assert.equal(workflowRunner.calls.length, 0, "the workflow must not run for an archived conversation");
  assert.equal(messageRepository.all().length, 0, "no message may be written to an archived conversation");
  assert.equal(conversationRepository.all()[0]!.status, "ARCHIVED", "the conversation must not be reactivated");
  assert.equal(conversationRepository.all()[0]!.lastMessageAt, archived.lastMessageAt);
  assert.equal(conversationRepository.all().length, 1, "no replacement conversation may be created");
});

test("an archived conversation is indistinguishable from a missing one", async () => {
  const { useCase } = buildUseCase({ conversations: [aConversation({ conversationId: "conv-1", status: "ARCHIVED" })] });

  const archivedError = await useCase.execute({ ...send, conversationId: "conv-1" }).catch((error: Error) => error);
  const missingError = await useCase.execute({ ...send, conversationId: "nope" }).catch((error: Error) => error);

  assert.equal(archivedError.message, missingError.message);
});

test("a workflow failure still persists a FAILED AI message and then propagates the error", async () => {
  const { useCase, conversationRepository, messageRepository } = buildUseCase({
    run: async () => {
      throw new Error("langgraph exploded");
    }
  });

  await assert.rejects(() => useCase.execute(send), /langgraph exploded/);

  const messages = messageRepository.all();
  assert.equal(messages.length, 2, "the user message and a FAILED AI message are both persisted");
  assert.equal(messages[0]!.senderType, "USER");
  assert.equal(messages[0]!.status, "COMPLETED");
  assert.equal(messages[1]!.senderType, "AI");
  assert.equal(messages[1]!.status, "FAILED");
  assert.equal(messages[1]!.content, AI_MESSAGE_FAILURE_CONTENT);
  assert.equal(messages[1]!.metadata.failed, true);

  // The conversation still exists and its activity timestamp reflects the turn.
  const conversation = conversationRepository.all()[0]!;
  assert.equal(conversation.lastMessageAt, messages[1]!.createdAt);
});

test("the underlying error text is never stored in the failed message", async () => {
  const { useCase, messageRepository } = buildUseCase({
    run: async () => {
      throw new Error("connect ECONNREFUSED 10.0.0.5:6379 while reading tools:app-1");
    }
  });

  await assert.rejects(() => useCase.execute(send));

  const stored = JSON.stringify(messageRepository.all());
  assert.equal(stored.includes("ECONNREFUSED"), false);
  assert.equal(stored.includes("10.0.0.5"), false);
});

test("a workflow that produces no final response is a 500 and is persisted as FAILED", async () => {
  const { useCase, messageRepository } = buildUseCase({ run: async () => ({ ...baseState, finalResponse: null }) });

  await assert.rejects(
    () => useCase.execute(send),
    (error: unknown) => {
      assert.equal((error as { statusCode?: number }).statusCode, 500);
      assert.equal((error as { code?: string }).code, "INTERNAL_SERVER_ERROR");
      return true;
    }
  );

  assert.equal(messageRepository.all()[1]!.status, "FAILED");
});

test("a long first message produces a truncated title, not a 4000-character one", async () => {
  const { useCase, conversationRepository } = buildUseCase();

  await useCase.execute({ ...send, message: "Show me ".repeat(200) });

  const title = conversationRepository.all()[0]!.title;
  assert.ok(title.length <= 60, `title was ${title.length} characters`);
});

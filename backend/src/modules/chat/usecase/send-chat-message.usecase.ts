import { randomUUID } from "node:crypto";

import type { ConversationContextMessage, GraphState } from "../../ai/graph/domain/types/graph-state.js";
import { AppError } from "../../../shared/errors/app-error.js";
import { ERROR_CODES } from "../../../shared/errors/error-codes.js";
import type { Conversation } from "../conversation/domain/entities/conversation.entity.js";
import { isContinuableConversationStatus } from "../conversation/domain/entities/conversation.entity.js";
import type { ConversationOwner, ConversationRepository } from "../conversation/domain/repository/conversation.repository.js";
import { buildConversationTitle } from "../conversation/domain/services/conversation-title.service.js";
import {
  AI_MESSAGE_FAILURE_CONTENT,
  CHAT_REQUEST_DEADLINE_MS,
  MAX_CONVERSATION_CONTEXT_MESSAGES
} from "../domain/constants/chat.constants.js";
import type { AiWorkflowRunner } from "../domain/ports/ai-workflow-runner.js";
import type { ApplicationLookup } from "../domain/ports/application-lookup.js";
import type { Message } from "../message/domain/entities/message.entity.js";
import type { MessageRepository } from "../message/domain/repository/message.repository.js";
import { timestampAfter } from "../message/domain/services/message-order.service.js";

/** Milestone 37. Injectable so the deadline is testable without waiting a minute. */
export type SendChatMessageOptions = {
  deadlineMs?: number;
};

export type SendChatMessageInput = {
  message: string;
  companyId: string;
  applicationId: string;
  userId: string;
  /** Absent starts a new conversation; present continues that one after an ownership check. */
  conversationId?: string;
};

export type SendChatMessageResult = {
  conversationId: string;
  /** The persisted AI reply's id — what the frontend renders and refers back to. */
  messageId: string;
  message: string;
};

/**
 * The frozen Chat flow (Architecture_Design.excalidraw "Chat Flow Diagram" /
 * PROJECT_CONTEXT.md Chapter 6 "Chat"):
 *
 *   Validate application → first message? create conversation : continue existing
 *   → Save User Message (Firestore) → fetch conversation context → LangGraph
 *   → Save AI Message (Firestore) → Update Conversation (lastMessageAt)
 *   → Return response
 *
 * Chapter 8 "Responsibility Separation" — "Chat Service handles database
 * operations and conversation retrieval; LangGraph handles AI reasoning" — is
 * why every read and write above happens here and not inside a graph node.
 */
export class SendChatMessageUseCase {
  private readonly deadlineMs: number;

  public constructor(
    private readonly applicationLookup: ApplicationLookup,
    private readonly aiWorkflowRunner: AiWorkflowRunner,
    private readonly conversationRepository: ConversationRepository,
    private readonly messageRepository: MessageRepository,
    options: SendChatMessageOptions = {}
  ) {
    this.deadlineMs = options.deadlineMs ?? CHAT_REQUEST_DEADLINE_MS;
  }

  /**
   * Milestone 37. A fresh instance each time rather than a shared constant: an
   * `AppError` carries a stack, and the one attached to an abort reason should
   * point at the turn that timed out.
   *
   * The message is deliberately the same shape the rest of the API uses and
   * carries no internal detail — not which node was running, not how far the
   * retry budget had been spent.
   */
  private timedOut(): AppError {
    return new AppError(
      "The AI workflow took too long to respond. Please try again.",
      504,
      ERROR_CODES.GATEWAY_TIMEOUT
    );
  }

  public async execute(input: SendChatMessageInput): Promise<SendChatMessageResult> {
    // Throws 404 NOT_FOUND when applicationId does not exist or belongs to a different company.
    await this.applicationLookup.execute(input.companyId, input.applicationId);

    const owner: ConversationOwner = { companyId: input.companyId, userId: input.userId };
    const conversation = input.conversationId
      ? await this.continueConversation(owner, input.applicationId, input.conversationId)
      : await this.createConversation(input);

    const userMessage = await this.saveUserMessage(conversation, input.message);
    const conversationContext = await this.loadConversationContext(owner, conversation, userMessage.messageId);

    let state: GraphState | null = null;
    let failure: unknown = null;

    // Milestone 37. The deadline covers the workflow and nothing else. The
    // Firestore reads above and the two writes below are fast, and cancelling a
    // write mid-flight would leave the conversation in exactly the inconsistent
    // state the failure handling exists to prevent — so the bound is drawn
    // around the only leg that can run for minutes.
    const deadline = new AbortController();
    const timer = setTimeout(() => deadline.abort(this.timedOut()), this.deadlineMs);

    try {
      state = await this.aiWorkflowRunner.execute({
        userMessage: input.message,
        conversationId: conversation.conversationId,
        companyId: input.companyId,
        applicationId: input.applicationId,
        userId: input.userId,
        conversationContext,
        signal: deadline.signal
      });

      if (!state.finalResponse) {
        failure = new AppError("The AI workflow did not produce a response.", 500, ERROR_CODES.INTERNAL_SERVER_ERROR);
      }
    } catch (error) {
      // The abort surfaces differently at each leaf — the OpenAI SDK's own
      // abort error, LangGraph's rethrown reason, a cancelled outbound request —
      // and `RunAiWorkflowUseCase` wraps anything unrecognised as a 500. The
      // signal is the one fact that is true in every case, so it decides, not
      // the error's shape.
      failure = deadline.signal.aborted ? this.timedOut() : error;
    } finally {
      // Always: a turn that finished in a second must not leave a timer holding
      // a reference to this controller for the rest of the minute.
      clearTimeout(timer);
    }

    // Both outcomes are persisted: a failed turn leaves a FAILED AI message
    // rather than a user message with nothing after it, so the stored
    // conversation always reflects what actually happened.
    const aiMessage = await this.saveAiMessage(conversation, userMessage.createdAt, state, failure !== null);
    await this.updateConversation(conversation, aiMessage.createdAt);

    if (failure !== null) {
      throw failure;
    }

    return {
      conversationId: conversation.conversationId,
      messageId: aiMessage.messageId,
      message: aiMessage.content
    };
  }

  private async createConversation(input: SendChatMessageInput): Promise<Conversation> {
    const now = new Date().toISOString();
    const conversation: Conversation = {
      conversationId: randomUUID(),
      companyId: input.companyId,
      applicationId: input.applicationId,
      userId: input.userId,
      // Excalidraw: "Title is generated automatically from the first user message."
      title: buildConversationTitle(input.message),
      status: "ACTIVE",
      lastMessageAt: now,
      createdAt: now,
      updatedAt: now
    };

    await this.conversationRepository.save(conversation);

    return conversation;
  }

  /**
   * A conversation the caller does not own, one that was soft-deleted, one
   * belonging to a different application, and one the owner has archived are
   * all indistinguishable 404s — the same shape Milestone 8 uses for a
   * cross-company integration, so no probe can tell "not yours" apart from
   * "does not exist". An archived conversation is never reactivated by writing
   * to it; the client must start a new conversation.
   */
  private async continueConversation(
    owner: ConversationOwner,
    applicationId: string,
    conversationId: string
  ): Promise<Conversation> {
    const conversation = await this.conversationRepository.findById(owner, conversationId);

    if (
      !conversation ||
      conversation.applicationId !== applicationId ||
      !isContinuableConversationStatus(conversation.status)
    ) {
      throw new AppError("Conversation not found.", 404, ERROR_CODES.NOT_FOUND);
    }

    return conversation;
  }

  private async saveUserMessage(conversation: Conversation, content: string): Promise<Message> {
    const message: Message = {
      messageId: randomUUID(),
      conversationId: conversation.conversationId,
      companyId: conversation.companyId,
      applicationId: conversation.applicationId,
      userId: conversation.userId,
      senderType: "USER",
      content,
      contentType: "TEXT",
      status: "COMPLETED",
      toolsUsed: [],
      metadata: {},
      createdAt: new Date().toISOString()
    };

    await this.messageRepository.save(message);

    return message;
  }

  /**
   * The message just saved is excluded: it is already passed to the workflow as
   * `userMessage`, and sending it twice would have the model answer a question
   * it can see repeated in its own history.
   */
  private async loadConversationContext(
    owner: ConversationOwner,
    conversation: Conversation,
    currentMessageId: string
  ): Promise<ConversationContextMessage[]> {
    const recent = await this.messageRepository.listRecentByConversation(
      owner,
      conversation.conversationId,
      MAX_CONVERSATION_CONTEXT_MESSAGES
    );

    return recent
      .filter((message) => message.messageId !== currentMessageId)
      .map((message) => ({ senderType: message.senderType, content: message.content }));
  }

  private async saveAiMessage(
    conversation: Conversation,
    userMessageCreatedAt: string,
    state: GraphState | null,
    failed: boolean
  ): Promise<Message> {
    const message: Message = {
      messageId: randomUUID(),
      conversationId: conversation.conversationId,
      companyId: conversation.companyId,
      applicationId: conversation.applicationId,
      userId: conversation.userId,
      senderType: "AI",
      content: failed ? AI_MESSAGE_FAILURE_CONTENT : (state?.finalResponse ?? AI_MESSAGE_FAILURE_CONTENT),
      // Generated answers are raw Markdown/text (Chapter 4: never rendered HTML).
      contentType: "MARKDOWN",
      status: failed ? "FAILED" : "COMPLETED",
      toolsUsed: state?.selectedTools.map((tool) => tool.toolId) ?? [],
      // Debug-only, and never the API response itself (excalidraw: "Do not store
      // complete API responses"). The underlying error text is left out too — it
      // can carry internal detail.
      metadata: {
        intent: state?.intent ?? null,
        retryCount: state?.retryCount ?? 0,
        toolExecutionFailed: state?.toolExecutionFailed ?? false,
        ...(failed ? { failed: true } : {})
      },
      createdAt: timestampAfter(userMessageCreatedAt, new Date().toISOString())
    };

    await this.messageRepository.save(message);

    return message;
  }

  /**
   * Milestone 35. `touch`, not `save`: `conversation` was read before the
   * workflow ran, and writing it back whole would revert a rename or an archive
   * that landed during the turn. Only the two fields a turn owns are written.
   */
  private async updateConversation(conversation: Conversation, lastMessageAt: string): Promise<void> {
    await this.conversationRepository.touch(conversation.conversationId, lastMessageAt);
  }
}

import type {
  ApiPaginatedResponse,
  ChatMessage,
  Conversation,
  ListConversationsQuery,
  ListMessagesQuery,
  SendMessageRequest,
  SendMessageResult,
  UpdateConversationRequest
} from "@copilot/types";

import type { ApiClient } from "../api-client";

/**
 * Feature API module for the Chat APIs — the eight routes the backend already
 * exposes, and nothing more. No endpoint is invented here.
 *
 * There is deliberately no streaming and no polling: the architecture defines a
 * WebSocket technology choice but no connection, authentication, event schema or
 * reconnect contract, and token streaming would conflict with the frozen
 * post-hoc Response Validation retry rule. A turn is one request and one answer.
 */

const BASE_PATH = "/api/chat";

/**
 * A chat turn runs several OpenAI calls plus an outbound call into the
 * customer's own API, and the backend bounds it at 60 seconds before answering
 * 504. The client must wait longer than the server does: at the shared 30s
 * default the request would abort locally first, and the user would see a
 * generic network error instead of the real deadline — while the backend still
 * finished the turn and stored a FAILED message they never heard about.
 */
export const CHAT_SEND_TIMEOUT_MS = 65_000;

export interface ChatApi {
  sendMessage(applicationId: string, body: SendMessageRequest): Promise<SendMessageResult>;
  listConversations(query: ListConversationsQuery): Promise<ApiPaginatedResponse<Conversation>>;
  getConversation(conversationId: string): Promise<Conversation>;
  renameConversation(conversationId: string, body: UpdateConversationRequest): Promise<Conversation>;
  archiveConversation(conversationId: string): Promise<Conversation>;
  deleteConversation(conversationId: string): Promise<void>;
  listMessages(conversationId: string, query?: ListMessagesQuery): Promise<ApiPaginatedResponse<ChatMessage>>;
  getMessage(messageId: string): Promise<ChatMessage>;
}

export const createChatApi = (client: ApiClient): ChatApi => ({
  sendMessage: async (applicationId, body) =>
    client.request<SendMessageResult>(`${BASE_PATH}/applications/${encodeURIComponent(applicationId)}/messages`, {
      method: "POST",
      body,
      timeoutMs: CHAT_SEND_TIMEOUT_MS
    }),

  listConversations: async (query) =>
    client.request<ApiPaginatedResponse<Conversation>>(`${BASE_PATH}/conversations`, {
      expect: "envelope",
      query: {
        // Required by the backend: conversations are scoped per application.
        applicationId: query.applicationId,
        page: query.page,
        limit: query.limit
      }
    }),

  getConversation: async (conversationId) =>
    client.request<Conversation>(`${BASE_PATH}/conversations/${encodeURIComponent(conversationId)}`),

  renameConversation: async (conversationId, body) =>
    client.request<Conversation>(`${BASE_PATH}/conversations/${encodeURIComponent(conversationId)}`, {
      method: "PATCH",
      body
    }),

  archiveConversation: async (conversationId) =>
    client.request<Conversation>(`${BASE_PATH}/conversations/${encodeURIComponent(conversationId)}/archive`, {
      method: "PATCH"
    }),

  /**
   * A soft delete — the backend sets `status: DELETED` rather than removing the
   * document, and a deleted conversation then 404s like one that never existed.
   */
  deleteConversation: async (conversationId) => {
    await client.request<unknown>(`${BASE_PATH}/conversations/${encodeURIComponent(conversationId)}`, {
      method: "DELETE"
    });
  },

  /**
   * Messages come back **oldest first**, so page 1 is the start of the
   * conversation rather than its most recent turn. Landing a transcript on the
   * newest messages is the caller's job, derived from `pagination.totalPages`;
   * there is no ordering parameter and none was added.
   */
  listMessages: async (conversationId, query = {}) =>
    client.request<ApiPaginatedResponse<ChatMessage>>(
      `${BASE_PATH}/conversations/${encodeURIComponent(conversationId)}/messages`,
      { expect: "envelope", query: { page: query.page, limit: query.limit } }
    ),

  getMessage: async (messageId) => client.request<ChatMessage>(`${BASE_PATH}/messages/${encodeURIComponent(messageId)}`)
});

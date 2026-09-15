/**
 * Request and result shapes for the Chat APIs (`/api/chat`), mirroring the
 * backend's DTOs exactly. Every schema there is `.strict()`, so an extra field
 * is a 400 rather than a field quietly ignored.
 */

export const MAX_MESSAGE_LENGTH = 4000;

export const MAX_CONVERSATION_TITLE_LENGTH = 200;

/**
 * `conversationId` is what makes this a new conversation or a continuation:
 * omitting it starts one, supplying it continues that one. `companyId` and
 * `userId` come from the JWT and are **rejected** if sent in the body.
 */
export interface SendMessageRequest {
  message: string;
  conversationId?: string;
}

/**
 * What the send endpoint returns — the AI's reply, not an echo of the user's
 * message. The user's own message is persisted server-side, so the transcript
 * has to be re-read to see both.
 */
export interface SendMessageResult {
  conversationId: string;
  messageId: string;
  message: string;
}

/** `applicationId` is required by the backend: conversations are per-application. */
export interface ListConversationsQuery {
  applicationId: string;
  page?: number;
  limit?: number;
}

export interface ListMessagesQuery {
  page?: number;
  limit?: number;
}

/** The only field a conversation update accepts. */
export interface UpdateConversationRequest {
  title: string;
}

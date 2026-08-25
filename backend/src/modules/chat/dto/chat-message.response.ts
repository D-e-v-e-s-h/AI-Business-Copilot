import type { SendChatMessageResult } from "../usecase/send-chat-message.usecase.js";

/**
 * `conversationId` and `messageId` are returned alongside the answer because
 * the frontend needs them to keep sending into the conversation it just started
 * and to address the reply it just rendered — without them the client would
 * have to list conversations again to find the one it created.
 */
export interface ChatMessageResponse {
  conversationId: string;
  messageId: string;
  message: string;
}

export const toChatMessageResponse = (result: SendChatMessageResult): ChatMessageResponse => ({
  conversationId: result.conversationId,
  messageId: result.messageId,
  message: result.message
});

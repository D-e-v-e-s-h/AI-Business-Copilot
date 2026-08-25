import type { Message, MessageContentType, MessageStatus, SenderType } from "../domain/entities/message.entity.js";

/**
 * Chapter 9 "Database Models vs DTOs". Two stored fields are deliberately not
 * exposed:
 *   - companyId/userId — ownership keys; a message is only ever returned to its
 *     owner, so echoing them back tells the caller nothing new.
 *   - metadata — the excalidraw defines it as "for debugging and future
 *     expansion"; it carries workflow internals (intent, retry counts) that
 *     have no meaning to a chat client and should not become a de-facto API.
 */
export interface MessageResponse {
  messageId: string;
  conversationId: string;
  applicationId: string;
  senderType: SenderType;
  content: string;
  contentType: MessageContentType;
  status: MessageStatus;
  toolsUsed: string[];
  createdAt: string;
}

export const toMessageResponse = (message: Message): MessageResponse => ({
  messageId: message.messageId,
  conversationId: message.conversationId,
  applicationId: message.applicationId,
  senderType: message.senderType,
  content: message.content,
  contentType: message.contentType,
  status: message.status,
  toolsUsed: message.toolsUsed,
  createdAt: message.createdAt
});

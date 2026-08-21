import type { SendChatMessageResult } from "../usecase/send-chat-message.usecase.js";

export interface ChatMessageResponse {
  message: string;
}

export const toChatMessageResponse = (result: SendChatMessageResult): ChatMessageResponse => ({
  message: result.message
});

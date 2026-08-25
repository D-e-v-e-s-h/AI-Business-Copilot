/**
 * Chapter 8 "Conversation Memory": "Fetch recent/relevant conversation
 * messages". The architecture does not fix a number; 20 is the project's chosen
 * window — enough for a multi-turn business question, bounded so an old
 * conversation can never grow the prompt without limit.
 */
export const MAX_CONVERSATION_CONTEXT_MESSAGES = 20;

/**
 * Stored as the content of an AI message whose generation failed.
 *
 * Deliberately a fixed string rather than the underlying error: a message
 * document is read back by the client, and the same rule that keeps internal
 * tool/API detail out of a generated answer (Chapter 8 "Response Validation")
 * applies to what is written to Firestore.
 */
export const AI_MESSAGE_FAILURE_CONTENT = "The assistant was unable to generate a response to this message.";

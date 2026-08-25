/**
 * Architecture_Design.excalidraw, conversations collection: "Title is generated
 * automatically from the first user message."
 *
 * Deterministic and pure — no second OpenAI call is made merely to name a
 * conversation (the same reasoning Chapter 8 applies to Response Validation:
 * do not spend an LLM call on something this lightweight). The title is a
 * whitespace-normalised prefix of the first user message, cut on a word
 * boundary when it has to be truncated.
 */
export const MAX_CONVERSATION_TITLE_LENGTH = 60;

const ELLIPSIS = "…";

/** Only reachable if a caller passes whitespace; the send DTO already rejects it. */
const FALLBACK_TITLE = "New conversation";

export const buildConversationTitle = (firstUserMessage: string): string => {
  const normalized = firstUserMessage.replace(/\s+/g, " ").trim();

  if (!normalized) {
    return FALLBACK_TITLE;
  }

  if (normalized.length <= MAX_CONVERSATION_TITLE_LENGTH) {
    return normalized;
  }

  const truncated = normalized.slice(0, MAX_CONVERSATION_TITLE_LENGTH - ELLIPSIS.length);
  const lastSpace = truncated.lastIndexOf(" ");
  const body = lastSpace > 0 ? truncated.slice(0, lastSpace) : truncated;

  return `${body.trimEnd()}${ELLIPSIS}`;
};

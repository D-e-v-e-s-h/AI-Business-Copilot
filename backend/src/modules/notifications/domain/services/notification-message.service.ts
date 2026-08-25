/**
 * A notification `message` is the one free-text field in the collection, and it
 * is composed at the trigger site from business values (an application name, a
 * tool count). Bounding it here — once, in pure domain code — keeps every
 * present and future trigger from being able to store an unbounded string in
 * Firestore, the same safety-by-construction reasoning behind Milestone 20's
 * `sanitizeActivityMetadata` and Milestone 19's `buildConversationTitle`.
 *
 * Whitespace is normalised so a name containing newlines cannot break the
 * rendered message, and an over-long message is cut on a word boundary rather
 * than mid-word.
 */
export const MAX_NOTIFICATION_MESSAGE_LENGTH = 300;

const ELLIPSIS = "…";

/** Only reachable if a trigger composes a blank message; no current one does. */
const FALLBACK_MESSAGE = "You have a new notification.";

export const buildNotificationMessage = (message: string): string => {
  const normalized = message.replace(/\s+/g, " ").trim();

  if (!normalized) {
    return FALLBACK_MESSAGE;
  }

  if (normalized.length <= MAX_NOTIFICATION_MESSAGE_LENGTH) {
    return normalized;
  }

  const truncated = normalized.slice(0, MAX_NOTIFICATION_MESSAGE_LENGTH - ELLIPSIS.length);
  const lastSpace = truncated.lastIndexOf(" ");
  const body = lastSpace > 0 ? truncated.slice(0, lastSpace) : truncated;

  return `${body.trimEnd()}${ELLIPSIS}`;
};

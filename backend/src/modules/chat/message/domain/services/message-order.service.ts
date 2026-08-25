import type { Message } from "../entities/message.entity.js";

/**
 * Chronological message ordering, oldest first.
 *
 * The frozen `messages` collection carries no sequence number, so ordering is
 * by `createdAt` (ISO-8601 UTC strings, which sort correctly lexicographically)
 * with `messageId` as a deterministic tie-breaker — two messages written inside
 * the same millisecond must still come back in a stable, repeatable order
 * rather than in whatever order the store happened to return them.
 *
 * The send path additionally guarantees an AI reply's `createdAt` is strictly
 * later than the user message it answers, so the tie-breaker never has to
 * decide the semantically meaningful case.
 */
export const compareMessagesChronologically = (left: Message, right: Message): number =>
  left.createdAt.localeCompare(right.createdAt) || left.messageId.localeCompare(right.messageId);

/**
 * Ensures a timestamp is strictly after `previous`, so a user message and the
 * AI reply generated for it can never share a `createdAt`.
 */
export const timestampAfter = (previous: string, now: string): string =>
  now > previous ? now : new Date(new Date(previous).getTime() + 1).toISOString();

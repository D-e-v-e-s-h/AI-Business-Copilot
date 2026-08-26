import { createHash } from "node:crypto";

/**
 * Architecture_Design.excalidraw "Collection 9: notification_recipients" — the
 * field set below is the Excalidraw's exactly (`recipientId, companyId, userId,
 * role, lastSeenAt, createdAt, updatedAt`), the standing Excalidraw-priority
 * rule established in Milestone 8.
 *
 * What it is, in the Excalidraw's own words: *"Stores observed users from
 * verified JWT requests for notification recipient resolution."* And what it is
 * **not**, equally in its own words:
 *
 *   - "JWT remains the source of truth for identity."
 *   - "This collection is NOT a user-management system."
 *   - "Users are recorded when they make an authenticated request."
 *   - "No email, phone number, credentials, or other PII is stored."
 *
 * That last line is why `email` is absent even though `auth.middleware.ts`
 * parses it from the token and `AuthenticatedUser` carries it: the directory
 * needs a `userId` to address a notification to and a `role` to resolve
 * permissions for, and nothing else. Every field here is already present in the
 * verified JWT, so this collection introduces no new *data* — only a place to
 * look it up when no request is in flight.
 *
 * The consequence, stated plainly because it shapes every use of this
 * collection: it knows exactly the users who have made an authenticated request
 * to the Copilot, and no others. A company whose Admin has never opened the
 * Copilot resolves to no recipients. That is a property of an observed
 * directory, not a defect to be worked around by inventing a recipient.
 */
export interface NotificationRecipient {
  recipientId: string;
  companyId: string;
  userId: string;
  /** The main-application role claim, as `ai_roles.mappedMainRole` matches it. */
  role: string;
  /** When this user was last observed making an authenticated request. */
  lastSeenAt: string;
  createdAt: string;
  updatedAt: string;
}

const RECIPIENT_ID_PREFIX = "recipient_";

const RECIPIENT_ID_HASH_LENGTH = 32;

/**
 * Deterministic recipient identity: one company + one user always produces the
 * same `recipientId`, on every instance and every observation.
 *
 * This is load-bearing rather than cosmetic, for the same reason
 * `computeToolId` is (Milestone 9). Observation runs on *every* authenticated
 * request across however many application instances are deployed, so a random
 * id would let two concurrent first-observations of the same user create two
 * documents — and a duplicated directory entry means a duplicated notification
 * for that user on every system event, forever. With a deterministic id the
 * second write is an idempotent overwrite of the first.
 *
 * The id is scoped by `companyId`, so the same `userId` string appearing at two
 * companies never collides, and the separator cannot appear in a hashed value.
 */
export const computeRecipientId = (companyId: string, userId: string): string =>
  RECIPIENT_ID_PREFIX +
  createHash("sha256").update(`${companyId}\n${userId}`).digest("hex").slice(0, RECIPIENT_ID_HASH_LENGTH);

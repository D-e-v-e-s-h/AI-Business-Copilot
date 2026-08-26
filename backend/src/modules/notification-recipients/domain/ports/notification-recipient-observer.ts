/**
 * The identity an observation records. Deliberately narrower than
 * `AuthenticatedUser`: `email` is parsed from the token but never persisted,
 * because the Excalidraw's own note on this collection says "No email, phone
 * number, credentials, or other PII is stored."
 */
export type ObservedIdentity = {
  companyId: string;
  userId: string;
  role: string;
};

/**
 * The internal write port the authenticated request path depends on, mirroring
 * Milestone 20's `ActivityLogger` and Milestone 21's `Notifier`.
 *
 * **`observe` never rejects.** Failure isolation lives in the implementation,
 * once, so the request path needs no `try`/`catch` of its own: directory
 * recording is a side effect of serving a request and must never be able to
 * fail one. The middleware additionally does not *await* it, so recording can
 * never add latency to a response either (approved decision 5).
 */
export interface NotificationRecipientObserver {
  observe(identity: ObservedIdentity): Promise<void>;
}

/**
 * Recipient resolution, as the notifications module needs it —
 * Architecture_Design.excalidraw "Notification Recipient Resolver".
 *
 * Declared structurally here rather than imported from the
 * notification-recipients module (the Milestone 12/14 lookup-port precedent),
 * so the fan-out depends on the *question* — "which users of this company hold
 * this permission?" — and not on the directory that currently answers it. If a
 * later milestone resolves recipients from somewhere else, this port is the
 * only thing that has to be satisfied.
 *
 * **`execute` never rejects**, and an empty array is an ordinary answer, not an
 * error: a company none of whose users has ever opened the Copilot has no
 * recipients, and a system event for it notifies nobody.
 */
export interface NotificationRecipientResolver {
  execute(companyId: string, permission: string): Promise<string[]>;
}

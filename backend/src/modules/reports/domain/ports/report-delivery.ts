import type { ReportDeliveryChannel } from "../../../report-settings/domain/entities/report-settings.entity.js";

/**
 * What the report generator hands to the delivery channel — the finished
 * document plus the identifiers needed to address and name it, and nothing
 * else. No rows, no metrics, no narrative: the recipient gets the PDF, and a
 * delivery adapter has no business reading the customer's business data.
 */
export type ReportDeliveryRequest = {
  companyId: string;
  applicationId: string;
  applicationName: string;
  /** The report's local calendar date, `YYYY-MM-DD`. */
  date: string;
  channel: ReportDeliveryChannel;
  /** `report_settings.deliveryDestination` — for WHATSAPP, an E.164 number. */
  destination: string;
  /** The already-rendered PDF. Never re-rendered for a retry (decision 4). */
  pdf: Buffer;
};

/**
 * Three outcomes, deliberately distinct:
 *
 *  - `DELIVERED` — the provider accepted the message.
 *  - `SKIPPED`   — delivery was never attempted for a reason that is *not* this
 *                  company's fault or problem: the platform has no WhatsApp
 *                  configuration at all, or the channel is one this adapter
 *                  does not serve. Nobody is notified, because nobody in the
 *                  company could act on it.
 *  - `FAILED`    — delivery was attempted, or could not be attempted because of
 *                  this company's own settings, and did not succeed. This is
 *                  the outcome that raises the Excalidraw's "Report Delivery
 *                  Failed" notification.
 *
 * `reason` is always safe to store and show: it names status codes and
 * configuration fields, never a token, a phone number or a provider response
 * body.
 */
export type ReportDeliveryResult =
  | { status: "DELIVERED"; attempts: number }
  | { status: "SKIPPED"; reason: string }
  | { status: "FAILED"; reason: string; attempts: number };

/**
 * The Excalidraw Report Generation Flow's "Send WhatsApp Report" node, behind a
 * port so the provider's HTTP details stay in `infrastructure/` and the report
 * use case never learns that WhatsApp is reached over the Graph API.
 *
 * **`deliver` never rejects.** Failure isolation lives in the implementation,
 * once, for the same reason it does on `Notifier` and `ActivityLogger`: a
 * report that has already been generated must never be failed because it could
 * not be sent. The use case still guards the call, because a port contract is a
 * promise rather than an enforcement.
 */
export interface ReportDeliveryPort {
  deliver(request: ReportDeliveryRequest): Promise<ReportDeliveryResult>;
}

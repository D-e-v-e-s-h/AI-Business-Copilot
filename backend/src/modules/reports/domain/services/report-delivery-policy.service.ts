import type { ReportSettings } from "../../../report-settings/domain/entities/report-settings.entity.js";
import { findDeliveryDestinationErrors } from "../../../report-settings/domain/services/delivery-destination.service.js";
import {
  MAX_REPORT_DELIVERY_RETRIES,
  NON_RETRYABLE_REPORT_DELIVERY_STATUS_CODES,
  REPORT_DELIVERY_RETRY_DELAYS_MS,
  RETRYABLE_REPORT_DELIVERY_STATUS_CODES
} from "../constants/report-delivery.constants.js";

export const isRetryableReportDeliveryStatus = (statusCode: number): boolean =>
  (RETRYABLE_REPORT_DELIVERY_STATUS_CODES as readonly number[]).includes(statusCode);

export const isStoppingReportDeliveryStatus = (statusCode: number): boolean =>
  (NON_RETRYABLE_REPORT_DELIVERY_STATUS_CODES as readonly number[]).includes(statusCode);

/**
 * The frozen retry policy as a pure decision, kept out of the HTTP adapter so
 * it is testable without a socket and reusable by any future delivery channel —
 * the `shouldRetryToolExecution` precedent.
 *
 * `attemptsSoFar` counts *completed* attempts (1 after the initial call), so the
 * bound is `MAX_REPORT_DELIVERY_RETRIES` retries and never an infinite loop.
 *
 * A `null` statusCode means the request produced no HTTP response at all
 * (timeout, connection refused, DNS failure). Transport failures are retried and
 * consume the same budget, so the frozen maximum still holds. Any status that is
 * neither retryable nor explicitly stopping — a 404 from a wrong base URL, a 418
 * from a proxy — is treated as *not* retryable: an unrecognised refusal is far
 * more likely to be permanent than transient, and the cost of guessing wrong is
 * two pointless calls to a messaging provider.
 */
export const shouldRetryReportDelivery = (statusCode: number | null, attemptsSoFar: number): boolean => {
  if (attemptsSoFar > MAX_REPORT_DELIVERY_RETRIES) {
    return false;
  }

  return statusCode === null || isRetryableReportDeliveryStatus(statusCode);
};

/**
 * How long to wait before the next attempt, given the attempts already made.
 * Clamped to the last configured delay so the schedule can never index past its
 * own table, even if the retry bound is raised without extending it.
 */
export const reportDeliveryRetryDelayMs = (attemptsSoFar: number): number => {
  const index = Math.max(0, attemptsSoFar - 1);

  return REPORT_DELIVERY_RETRY_DELAYS_MS[Math.min(index, REPORT_DELIVERY_RETRY_DELAYS_MS.length - 1)]!;
};

/**
 * Why this document's settings cannot be delivered, or `null` when they can.
 *
 * This is the *company's* half of deliverability — a missing or malformed
 * destination — as opposed to the platform's half (whether WhatsApp is
 * configured at all), which only the adapter knows. The split matters because
 * the two produce different outcomes: this one is a FAILED delivery the
 * company's own users are notified about and can fix, the other is a SKIPPED
 * one they cannot.
 *
 * Writes have been validated since Milestone 26, so in practice this catches
 * settings documents created before the field existed.
 */
export const describeUndeliverableSettings = (
  settings: Pick<ReportSettings, "deliveryChannel" | "deliveryDestination">
): string | null => {
  const errors = findDeliveryDestinationErrors(settings.deliveryChannel, settings.deliveryDestination);
  const [message] = Object.values(errors);

  return message ?? null;
};

/**
 * The file name the recipient sees. Built from the application name and report
 * date so a chat history of daily reports is readable, and reduced to a
 * conservative character set because it travels through a provider's multipart
 * upload and ends up as a file name on someone's phone.
 */
export const buildReportDocumentFileName = (applicationName: string, date: string): string => {
  const safeName = applicationName
    .normalize("NFKD")
    .replace(/[^A-Za-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);

  return `${safeName || "report"}-${date}.pdf`;
};

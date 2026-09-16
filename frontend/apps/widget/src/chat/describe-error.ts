import { ApiError } from "@copilot/api-client";

/**
 * Turns a failure into one sentence an end user of the *customer's* product can
 * act on.
 *
 * Deliberately a widget-local copy rather than an import of the dashboard's
 * `describeChatError`. Two reasons, and the second is the real one: packages may
 * not depend on apps and an app may certainly not depend on another app; and the
 * audience differs. The dashboard talks to an operator and can say "check that
 * the backend is running". This talks to somebody using a shop or a CRM who has
 * no idea the Copilot exists, so nothing here names an internal component, a
 * deadline in seconds, or a thing only an administrator could fix.
 */

export interface DescribedError {
  message: string;
  /** Correlation id to quote to support, when the failure reached the backend. */
  requestId: string | null;
  /** Whether offering the text back for an explicit retry makes sense. */
  retryable: boolean;
}

const GENERIC = "Something went wrong. Please try again.";

export const describeError = (error: unknown): DescribedError => {
  if (!(error instanceof ApiError)) {
    // A `tokenProvider` that throws or resolves to something unusable lands
    // here. It is the host application's failure, not the user's, and there is
    // nothing they can do about it beyond retrying.
    return {
      message: error instanceof Error && error.message !== "" ? error.message : GENERIC,
      requestId: null,
      retryable: true
    };
  }

  const requestId = error.requestId;

  switch (error.code) {
    case "GATEWAY_TIMEOUT":
      // The backend stored a FAILED reply and the turn is genuinely over. The
      // user's message was persisted before the workflow ran, so resending it
      // would store it twice — hence retryable: false. There is no idempotency
      // key in the contract that would make an automatic retry safe.
      return { message: "The assistant took too long to answer. Please try asking again.", requestId, retryable: false };

    case "RATE_LIMITED":
      return { message: "That was a lot of messages at once. Please wait a moment and try again.", requestId, retryable: true };

    case "UNAUTHORIZED":
      // The JWT belongs to the host application. The user cannot refresh it and
      // the widget must not try: it has no login of its own.
      return { message: "Your session has expired. Please refresh the page and try again.", requestId, retryable: false };

    case "FORBIDDEN":
      return { message: "You do not have permission to use the assistant here.", requestId, retryable: false };

    case "NOT_FOUND":
      return { message: "The assistant is not available for this application.", requestId, retryable: false };

    case "VALIDATION_ERROR":
      // Rendered from the backend's own field message rather than re-checked
      // here; the composer's length counter is an affordance, not validation.
      return { message: error.fields?.["body.message"] ?? error.message, requestId, retryable: true };

    case "CLIENT_TIMEOUT":
      return { message: "The assistant did not answer in time. Please try again.", requestId, retryable: true };

    case "CLIENT_NETWORK_ERROR":
      return { message: "The assistant could not be reached. Please check your connection and try again.", requestId, retryable: true };

    case "CLIENT_ABORTED":
      return { message: "The message was cancelled.", requestId, retryable: true };

    default:
      // An unknown code must not crash the widget, and the backend's own message
      // is better than a generic one when there is one.
      return { message: error.message === "" ? GENERIC : error.message, requestId, retryable: true };
  }
};

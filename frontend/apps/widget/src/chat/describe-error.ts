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
 *
 * SAFE USER-FACING MESSAGES (Architecture_Design.excalidraw, Milestone 56).
 * Every sentence this returns is written here. No raw message from a backend
 * exception, a proxy, a transport failure or a host's `tokenProvider` is ever
 * passed through — there is exactly one exception, `VALIDATION_ERROR`, and it is
 * argued for at its own branch below.
 *
 * The function stays **pure**. Reporting the original error to the host's
 * `onError` is a separate concern and belongs at the boundary that still holds
 * the original error; see `use-widget-chat.ts`.
 */

export interface DescribedError {
  message: string;
  /** Correlation id to quote to support, when the failure reached the backend. */
  requestId: string | null;
  /** Whether offering the text back for an explicit retry makes sense. */
  retryable: boolean;
}

const GENERIC = "Something went wrong. Please try again.";
const SERVER = "The assistant is having trouble right now. Please try again in a moment.";
const SESSION_EXPIRED = "Your session has expired. Please refresh the page and try again.";
const NOT_PERMITTED = "You do not have permission to use the assistant here.";
const UNAVAILABLE = "The assistant is not available for this application.";
const CONFLICTED = "That request could not be completed. Please try again.";
const TOO_MANY = "That was a lot of messages at once. Please wait a moment and try again.";
const ANSWERED_TOO_SLOWLY = "The assistant took too long to answer. Please try asking again.";
const NO_ANSWER_IN_TIME = "The assistant did not answer in time. Please try again.";
const UNREACHABLE = "The assistant could not be reached. Please check your connection and try again.";
const CANCELLED = "The message was cancelled.";
const UNREADABLE = "The assistant's reply could not be read. Please try again.";

/**
 * The one sentence a *render* failure may show (Milestone 58).
 *
 * It lives here with the rest of the user-facing vocabulary rather than inside
 * the error boundary, because Milestone 56's rule is that every sentence the
 * widget shows an end user is written in this file — and a render crash is the
 * failure with the least excuse for improvising, since the only alternative text
 * available is a JavaScript internal.
 *
 * It says the assistant rather than the widget, and it does not offer a retry:
 * there is nothing for the user to retry. Closing and reopening the panel gives
 * them a clean boundary, and the close control stays available beside this.
 */
export const WIDGET_RENDER_FAILURE = "The assistant could not be displayed. Please close it and try again.";

/**
 * The fallback for an `ApiError` whose code this file does not recognise.
 *
 * Two things arrive here, and neither may be described from its own message. A
 * backend code added after this was written carries whatever sentence that
 * handler chose, written for an operator. And `HTTP_<status>` — the code the
 * client synthesises when a response carries no envelope at all — carries
 * "Request failed with status 502.", which is a proxy's problem leaking into a
 * shopper's chat window.
 *
 * The status is the one piece of a stranger's failure that is structured, known
 * and safe, so the answer is derived from it alone.
 */
const fromStatus = (status: number | null): { message: string; retryable: boolean } => {
  if (status === null) {
    return { message: GENERIC, retryable: true };
  }

  switch (status) {
    case 401:
      return { message: SESSION_EXPIRED, retryable: false };
    case 403:
      return { message: NOT_PERMITTED, retryable: false };
    case 404:
      return { message: UNAVAILABLE, retryable: false };
    case 408:
      return { message: NO_ANSWER_IN_TIME, retryable: true };
    case 409:
      return { message: CONFLICTED, retryable: true };
    case 429:
      return { message: TOO_MANY, retryable: true };
    // An enveloped 504 is handled by its code above; this is the unenveloped
    // one, and the same reasoning applies — the request may well have reached
    // the backend and been persisted, so it is not offered back for a retry.
    case 504:
      return { message: ANSWERED_TOO_SLOWLY, retryable: false };
    default:
      return status >= 500 ? { message: SERVER, retryable: true } : { message: GENERIC, retryable: true };
  }
};

export const describeError = (error: unknown): DescribedError => {
  if (!(error instanceof ApiError)) {
    /**
     * A `tokenProvider` that throws or resolves to something unusable lands
     * here, and so does anything else thrown on the way to a request.
     *
     * Through Milestone 55 this branch returned `error.message`, on the argument
     * that a host rejecting with "Your session expired, please sign in again"
     * writes a better sentence than any generic one. The other half of that
     * choice is what decided it: the widget cannot tell that message apart from
     * `SQLSTATE[08006] could not connect to session store`, or from a stack, and
     * a shopper on the customer's checkout page would read either. The host's
     * own wording is not worth showing an internal one, so the message is fixed
     * here and the original error goes to `onError` instead.
     */
    return { message: GENERIC, requestId: null, retryable: true };
  }

  const requestId = error.requestId;

  switch (error.code) {
    case "GATEWAY_TIMEOUT":
      // The backend stored a FAILED reply and the turn is genuinely over. The
      // user's message was persisted before the workflow ran, so resending it
      // would store it twice — hence retryable: false. There is no idempotency
      // key in the contract that would make an automatic retry safe.
      return { message: ANSWERED_TOO_SLOWLY, requestId, retryable: false };

    case "RATE_LIMITED":
      return { message: TOO_MANY, requestId, retryable: true };

    case "UNAUTHORIZED":
      // The JWT belongs to the host application. The user cannot refresh it and
      // the widget must not try: it has no login of its own.
      return { message: SESSION_EXPIRED, requestId, retryable: false };

    case "FORBIDDEN":
      return { message: NOT_PERMITTED, requestId, retryable: false };

    case "NOT_FOUND":
      return { message: UNAVAILABLE, requestId, retryable: false };

    case "CONFLICT":
      // Not the envelope's message. A conflict is reported by whichever handler
      // detected it, in its own words, and those words describe the backend's
      // state rather than anything the user did.
      return { message: CONFLICTED, requestId, retryable: true };

    case "INTERNAL_SERVER_ERROR":
      return { message: SERVER, requestId, retryable: true };

    case "VALIDATION_ERROR": {
      /**
       * **The one branch that renders a backend string, and the boundary is
       * exactly here.**
       *
       * A `VALIDATION_ERROR` message is written *for* the person who typed the
       * request — "message must be at most 4000 characters" — and it is the
       * composer's only real length feedback, since the client-side counter is
       * an affordance rather than validation. It is also the only error the
       * backend produces before reaching any handler, so it cannot carry an
       * exception's text.
       *
       * This does not generalise. Every other code is mapped, precisely so that
       * "the backend said something useful once" never becomes "show whatever
       * the backend said".
       */
      const detail = error.fields?.["body.message"] ?? error.message;

      return { message: detail === "" ? GENERIC : detail, requestId, retryable: true };
    }

    case "CLIENT_TIMEOUT":
      return { message: NO_ANSWER_IN_TIME, requestId, retryable: true };

    case "CLIENT_NETWORK_ERROR":
      return { message: UNREACHABLE, requestId, retryable: true };

    case "CLIENT_ABORTED":
      return { message: CANCELLED, requestId, retryable: true };

    case "CLIENT_MALFORMED_RESPONSE": {
      // The body did not parse, or did not carry the envelope. Whatever the
      // client managed to say about that describes a transport, not a chat.
      return { message: UNREADABLE, requestId, retryable: true };
    }

    default: {
      const { message, retryable } = fromStatus(error.status);

      return { message, requestId, retryable };
    }
  }
};

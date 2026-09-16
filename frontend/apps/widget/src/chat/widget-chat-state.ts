import type { SendMessageResult } from "@copilot/types";

/**
 * The widget's entire chat state, as a pure reducer.
 *
 * It is pure and React-free on purpose: every rule that matters here — when a
 * conversation id is adopted, what survives a failure, why a 504 is not a
 * retry — is testable without a DOM, which this workspace deliberately has no
 * jsdom for.
 *
 * SESSION-SCOPED TRANSCRIPT (Milestone 45 decision). The widget never calls
 * `GET /api/chat/conversations` or `GET /api/chat/conversations/:id/messages`.
 * `backend/src/config/cors.ts` grants a customer's `allowedOrigins` exactly one
 * route shape — `/api/chat/applications/:applicationId/...` — so from a real
 * customer page the read routes carry no CORS header and the browser blocks
 * them. The transcript is therefore what this session sent and received, and
 * history does not survive a page reload. A read-backed transcript is a future
 * milestone gated on a backend/CORS decision, not an omission here.
 */

/** A turn as the widget knows it. */
export interface WidgetTurn {
  /** Stable key for React. Not a server id — see `messageId`. */
  id: string;
  sender: "USER" | "AI";
  content: string;
  /**
   * The backend's own message id, present only on an AI reply that came back
   * from `SendMessageResult`.
   *
   * A USER turn never has one. The send endpoint returns the AI's reply alone —
   * the user's message is persisted server-side and never echoed back — so what
   * is rendered for the user is a **local echo** of what they typed, not a
   * server-confirmed record. Keeping the distinction in the data stops the two
   * from being conflated later.
   */
  messageId: string | null;
  /** Wall-clock time this turn was added locally; no server timestamp exists for a USER turn. */
  at: string;
  /** An AI turn the backend never produced, because the turn failed. */
  failed: boolean;
}

export interface WidgetChatState {
  /** `null` means the next message starts a new conversation. */
  conversationId: string | null;
  turns: WidgetTurn[];
  sending: boolean;
  /** The failure of the most recent send, kept until the next attempt. */
  error: unknown;
  /**
   * The text of the last send that failed, so an explicit retry can offer it
   * back. Never retried automatically: the backend persists the user's message
   * *before* running the workflow, so a 504 has already stored it and an
   * automatic resend would duplicate it. There is no idempotency key in the
   * contract to make that safe.
   */
  retryableMessage: string | null;
}

export type WidgetChatAction =
  | { type: "SEND_STARTED"; message: string; turnId: string; at: string }
  | { type: "SEND_SUCCEEDED"; result: SendMessageResult; turnId: string; at: string }
  | { type: "SEND_FAILED"; error: unknown; message: string }
  | { type: "ERROR_DISMISSED" }
  | { type: "CONVERSATION_RESET" };

export const initialWidgetChatState: WidgetChatState = {
  conversationId: null,
  turns: [],
  sending: false,
  error: null,
  retryableMessage: null
};

export const widgetChatReducer = (state: WidgetChatState, action: WidgetChatAction): WidgetChatState => {
  switch (action.type) {
    case "SEND_STARTED":
      return {
        ...state,
        sending: true,
        // Cleared now rather than on success: the previous failure is no longer
        // the current state of the conversation once a new turn is in flight.
        error: null,
        retryableMessage: null,
        turns: [
          ...state.turns,
          {
            id: action.turnId,
            sender: "USER",
            content: action.message,
            messageId: null,
            at: action.at,
            failed: false
          }
        ]
      };

    case "SEND_SUCCEEDED":
      return {
        ...state,
        sending: false,
        error: null,
        retryableMessage: null,
        // Adopted on every success, not only the first: it is the id the backend
        // actually used, and re-reading it costs nothing.
        conversationId: action.result.conversationId,
        turns: [
          ...state.turns,
          {
            id: action.turnId,
            sender: "AI",
            content: action.result.message,
            messageId: action.result.messageId,
            at: action.at,
            failed: false
          }
        ]
      };

    case "SEND_FAILED":
      // The user's turn stays on screen. On a 504 the backend has already stored
      // it and produced a FAILED AI message, so removing it here would show the
      // user less than actually happened.
      return {
        ...state,
        sending: false,
        error: action.error,
        retryableMessage: action.message
      };

    case "ERROR_DISMISSED":
      return { ...state, error: null, retryableMessage: null };

    case "CONVERSATION_RESET":
      return initialWidgetChatState;

    default:
      return state;
  }
};

/** True when the composer should accept input. */
export const canSend = (state: WidgetChatState, draft: string, maxLength: number): boolean =>
  !state.sending && draft.trim() !== "" && draft.length <= maxLength;

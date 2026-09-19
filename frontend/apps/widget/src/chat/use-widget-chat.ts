import { useCallback, useReducer, useRef } from "react";
import type { ChatApi } from "@copilot/api-client";
import type { SendMessageRequest } from "@copilot/types";

import {
  initialWidgetChatState,
  widgetChatReducer,
  type WidgetChatState,
  type WidgetTurn
} from "./widget-chat-state";

/**
 * The widget's only stateful hook.
 *
 * There is deliberately **no TanStack Query**. The widget is a standalone IIFE
 * that already bundles React into an arbitrary customer page, and Query would
 * add weight to serve one conversation with no cache graph, no cross-list
 * invalidation and — under the Milestone 45 session-scoped decision — no GET at
 * all. The dashboard's reason for it does not exist here.
 *
 * Everything that decides anything lives in `widget-chat-state.ts`, which is
 * pure; this hook only performs the call and converts its outcome into actions.
 */

/** The host's optional diagnostics hook, as `ResolvedWidgetConfig` carries it. */
export type WidgetErrorReporter = (error: unknown) => void;

/**
 * Hands the **original** error to the host's `onError`, if it supplied one.
 *
 * This is the boundary the architecture's error-handling note describes: the
 * raw error is still intact here, and the safe sentence the user reads is
 * produced separately, further down, by `describeError`. Passing the described
 * message instead would defeat the point — the host would get the sanitised
 * string and lose the cause it needs to debug with.
 *
 * A callback that throws is swallowed. It belongs to the customer's page, it
 * runs while something has already failed, and a broken logger must not turn a
 * handled chat failure into an unhandled rejection in somebody else's
 * application — nor replace the message the user was about to read. Nothing is
 * written to the console: the widget runs inside a page it does not own, and
 * `onError` exists precisely so that the host decides where diagnostics go.
 */
const reportToHost = (onError: WidgetErrorReporter | null | undefined, error: unknown): void => {
  if (typeof onError !== "function") {
    return;
  }

  try {
    onError(error);
  } catch {
    /* the host's diagnostics failing is not the user's problem */
  }
};

/** Distinct enough to key React rows within one session; not a server id. */
const createTurnId = (): string => {
  const cryptoApi = globalThis.crypto as Crypto | undefined;

  if (cryptoApi !== undefined && typeof cryptoApi.randomUUID === "function") {
    return cryptoApi.randomUUID();
  }

  return `turn-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
};

export interface WidgetChat extends WidgetChatState {
  turns: WidgetTurn[];
  /** Resolves when the turn was accepted, rejects when it was not. */
  send: (message: string) => Promise<void>;
  dismissError: () => void;
  startNewConversation: () => void;
}

export const useWidgetChat = (
  chatApi: ChatApi,
  applicationId: string,
  /**
   * The host's diagnostics hook. Every failure a turn can produce passes
   * through the single catch below — a rejected `tokenProvider`, a transport
   * failure, any `ApiError` — which makes this the one place that sees the
   * original error for the whole send path.
   */
  onError?: WidgetErrorReporter | null
): WidgetChat => {
  const [state, dispatch] = useReducer(widgetChatReducer, initialWidgetChatState);

  /**
   * The conversation id is mirrored in a ref because `send` is called from an
   * event handler that may hold a closure over an older render. Reading the
   * reducer's value through `state` there could omit an id the previous turn
   * had just established, which would silently start a second conversation.
   */
  const conversationIdRef = useRef<string | null>(null);
  const sendingRef = useRef(false);

  const send = useCallback(
    async (message: string): Promise<void> => {
      // Guards a double submit from Enter and the button racing each other; the
      // reducer's `sending` flag drives the UI, this drives correctness.
      if (sendingRef.current) {
        return;
      }

      sendingRef.current = true;

      const userTurnId = createTurnId();
      dispatch({ type: "SEND_STARTED", message, turnId: userTurnId, at: new Date().toISOString() });

      const conversationId = conversationIdRef.current;
      // Omitting `conversationId` is what starts a new conversation. The schema
      // is `.strict()`, so sending `undefined` explicitly is not the same thing
      // as leaving the key out — build the body rather than spreading a null.
      const body: SendMessageRequest = conversationId === null ? { message } : { message, conversationId };

      try {
        const result = await chatApi.sendMessage(applicationId, body);

        conversationIdRef.current = result.conversationId;
        dispatch({ type: "SEND_SUCCEEDED", result, turnId: createTurnId(), at: new Date().toISOString() });
      } catch (error) {
        // Before the dispatch, so the host is told about the failure whether or
        // not the panel is still mounted to render it.
        reportToHost(onError, error);
        dispatch({ type: "SEND_FAILED", error, message });
        throw error;
      } finally {
        sendingRef.current = false;
      }
    },
    [chatApi, applicationId, onError]
  );

  const dismissError = useCallback(() => {
    dispatch({ type: "ERROR_DISMISSED" });
  }, []);

  const startNewConversation = useCallback(() => {
    conversationIdRef.current = null;
    dispatch({ type: "CONVERSATION_RESET" });
  }, []);

  return { ...state, send, dismissError, startNewConversation };
};

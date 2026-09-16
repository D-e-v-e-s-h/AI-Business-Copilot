import { tokens } from "@copilot/ui";

import type { ResolvedWidgetConfig } from "../types";
import { Composer } from "./composer";
import { describeError } from "./describe-error";
import { MessageList } from "./message-list";
import { PanelHeader } from "./panel-header";
import type { WidgetChat } from "./use-widget-chat";

export interface ChatPanelProps {
  config: ResolvedWidgetConfig;
  /**
   * Owned by `WidgetRoot`, not by this component. Closing the panel unmounts
   * it, and a `useWidgetChat` living here would take the session's whole
   * transcript and its conversation id with it - so reopening would silently
   * start a second conversation. The state outlives the panel deliberately.
   */
  chat: WidgetChat;
  onClose: () => void;
}

/**
 * The chat interface.
 *
 * One turn is one request and one answer: `POST /api/chat/applications/:id/
 * messages`, the user's text echoed locally, the AI's reply appended from the
 * response. No streaming, no WebSocket, no polling — the architecture names a
 * WebSocket technology but defines no connection, authentication, event schema
 * or reconnect contract.
 */
export const ChatPanel = ({ config, chat, onClose }: ChatPanelProps) => {
  const described = chat.error === null ? null : describeError(chat.error);

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        height: "100%",
        minHeight: 0,
        fontFamily: tokens.font.family,
        color: tokens.color.text
      }}
    >
      <PanelHeader
        title={config.title}
        primaryColor={config.primaryColor}
        canStartNew={chat.turns.length > 0}
        onStartNew={chat.startNewConversation}
        onClose={onClose}
      />

      <MessageList
        turns={chat.turns}
        sending={chat.sending}
        greeting={config.greeting}
        primaryColor={config.primaryColor}
      />

      {described !== null ? (
        <div
          role="alert"
          style={{
            display: "flex",
            alignItems: "flex-start",
            gap: tokens.space(2),
            margin: `0 ${tokens.space(3)}`,
            padding: tokens.space(3),
            border: `1px solid ${tokens.color.danger}`,
            borderRadius: tokens.radius.sm,
            color: tokens.color.danger,
            fontSize: tokens.font.size.sm,
            lineHeight: 1.4
          }}
        >
          <span style={{ flex: 1 }}>
            {described.message}
            {described.requestId !== null ? (
              <span style={{ display: "block", marginTop: tokens.space(1), color: tokens.color.textMuted }}>
                Reference: {described.requestId}
              </span>
            ) : null}
          </span>

          <button
            type="button"
            onClick={chat.dismissError}
            aria-label="Dismiss"
            style={{
              border: "none",
              background: "transparent",
              color: tokens.color.danger,
              cursor: "pointer",
              fontSize: tokens.font.size.md,
              padding: 0,
              lineHeight: 1
            }}
          >
            ×
          </button>
        </div>
      ) : null}

      <Composer
        state={chat}
        placeholder={config.placeholder}
        primaryColor={config.primaryColor}
        onSend={chat.send}
        /**
         * Offered back only when repeating the message is actually safe. After a
         * 504 it is not: the backend persists the user's message before running
         * the workflow, so it is already stored, and there is no idempotency key
         * in the contract. Nothing here ever resends on its own.
         */
        retryableMessage={described?.retryable === true ? chat.retryableMessage : null}
      />
    </div>
  );
};

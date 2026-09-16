import { useState, type FormEvent, type KeyboardEvent } from "react";
import { tokens } from "@copilot/ui";
import { MAX_MESSAGE_LENGTH } from "@copilot/types";

import { canSend, type WidgetChatState } from "./widget-chat-state";

export interface ComposerProps {
  /**
   * The whole chat state rather than `sending` alone, so the send rule is the
   * reducer's `canSend` and not a second copy of it living here.
   */
  state: WidgetChatState;
  placeholder: string;
  primaryColor: string;
  /** Resolves when the turn was accepted, rejects when it was not. */
  onSend: (message: string) => Promise<void>;
  /** Offered back after a failure the user may reasonably repeat. */
  retryableMessage: string | null;
}

/**
 * The composer.
 *
 * The box is cleared only once a turn has actually been accepted. Clearing on
 * submit would lose the text on every failure that happens before the backend
 * persists anything — a 429 from the rate limiter, a 400, a 403 — none of which
 * reach the use case that stores the user's message.
 *
 * `MAX_MESSAGE_LENGTH` gates the send button, but this is an affordance rather
 * than validation: the backend's Zod schema remains the only authority, and its
 * 400 is rendered as-is if the two ever disagree. The gate itself is `canSend`
 * from the reducer, which is pure and tested; only the too-long *styling* is
 * derived here, because that one needs to tell a long draft from an empty one.
 */
export const Composer = ({ state, placeholder, primaryColor, onSend, retryableMessage }: ComposerProps) => {
  const [message, setMessage] = useState("");

  const { sending } = state;
  const trimmed = message.trim();
  const tooLong = message.length > MAX_MESSAGE_LENGTH;
  const canSubmit = canSend(state, message, MAX_MESSAGE_LENGTH);

  const submit = (): void => {
    if (!canSubmit) {
      return;
    }

    void onSend(trimmed)
      .then(() => {
        // Cleared only from the value that was actually sent, so anything typed
        // while the turn was in flight survives.
        setMessage((current) => (current === message ? "" : current));
      })
      .catch(() => {
        // Keep the text so the user can retry. The failure renders above, from
        // the panel's `error` state; catching here only stops an unhandled
        // rejection.
      });
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    submit();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    // Enter sends, Shift+Enter is a newline.
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      submit();
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      style={{
        display: "flex",
        alignItems: "flex-end",
        gap: tokens.space(2),
        padding: tokens.space(3),
        borderTop: `1px solid ${tokens.color.border}`,
        background: tokens.color.background
      }}
    >
      <textarea
        value={message}
        disabled={sending}
        onChange={(event) => {
          setMessage(event.target.value);
        }}
        onKeyDown={handleKeyDown}
        rows={2}
        placeholder={retryableMessage !== null && message === "" ? retryableMessage : placeholder}
        aria-label="Message"
        style={{
          flex: 1,
          fontFamily: tokens.font.family,
          fontSize: tokens.font.size.md,
          color: tokens.color.text,
          background: tokens.color.background,
          padding: tokens.space(2),
          border: `1px solid ${tooLong ? tokens.color.danger : tokens.color.border}`,
          borderRadius: tokens.radius.sm,
          resize: "none",
          boxSizing: "border-box",
          outline: "none"
        }}
      />

      <button
        type="submit"
        disabled={!canSubmit}
        style={{
          border: "none",
          borderRadius: tokens.radius.sm,
          padding: `${tokens.space(2)} ${tokens.space(3)}`,
          background: canSubmit ? primaryColor : tokens.color.border,
          color: canSubmit ? tokens.color.primaryText : tokens.color.textMuted,
          fontFamily: tokens.font.family,
          fontSize: tokens.font.size.md,
          cursor: canSubmit ? "pointer" : "default"
        }}
      >
        {sending ? "…" : "Send"}
      </button>
    </form>
  );
};

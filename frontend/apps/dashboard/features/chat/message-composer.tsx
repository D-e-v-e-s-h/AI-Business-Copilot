"use client";

import { useState, type FormEvent, type KeyboardEvent } from "react";
import { ApiError } from "@copilot/api-client";
import { Button, tokens } from "@copilot/ui";
import { MAX_MESSAGE_LENGTH } from "@copilot/types";

import { describeChatError } from "../../hooks/use-chat-mutations";

export interface MessageComposerProps {
  disabled: boolean;
  disabledReason?: string;
  sending: boolean;
  error: unknown;
  /**
   * Resolves when the turn was accepted and rejects when it was not. The
   * composer needs the outcome, not just the intent: it clears the box on
   * success and keeps the text on every failure.
   */
  onSend: (message: string) => Promise<void>;
}

/**
 * The composer.
 *
 * Failures render here rather than as a toast: a 504 or a 429 belongs beside the
 * message the user just typed.
 *
 * The box is cleared only once a turn has actually been accepted. Clearing on
 * submit would lose the text on every failure that happens before the backend
 * persists anything — a 429 from the rate limiter, a 400, a 403 — none of which
 * reach the use case that stores the user's message. (A 504 is the one failure
 * that does persist it, because the message is saved before the workflow runs,
 * but that is not a reason to discard the other three.)
 */
export const MessageComposer = ({ disabled, disabledReason, sending, error, onSend }: MessageComposerProps) => {
  const [message, setMessage] = useState("");

  const trimmed = message.trim();
  const tooLong = message.length > MAX_MESSAGE_LENGTH;
  const canSend = !disabled && !sending && trimmed !== "" && !tooLong;

  const submit = (): void => {
    if (!canSend) {
      return;
    }

    void onSend(trimmed)
      .then(() => {
        // Cleared only now, and only from the value that was actually sent, so
        // anything typed while the turn was in flight survives.
        setMessage((current) => (current === message ? "" : current));
      })
      .catch(() => {
        // Keep the text so the user can retry. The failure renders above, from
        // the `error` prop; swallowing it here only stops an unhandled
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

  const validationFields = error instanceof ApiError ? error.fields : null;

  return (
    <form onSubmit={handleSubmit} style={{ display: "grid", gap: tokens.space(2), fontFamily: tokens.font.family }}>
      {error ? (
        <p
          role="alert"
          style={{
            margin: 0,
            padding: tokens.space(3),
            border: `1px solid ${tokens.color.danger}`,
            borderRadius: tokens.radius.sm,
            color: tokens.color.danger,
            fontSize: tokens.font.size.md
          }}
        >
          {describeChatError(error)}
          {validationFields?.["body.message"] ? ` (${validationFields["body.message"]})` : ""}
        </p>
      ) : null}

      <textarea
        value={message}
        disabled={disabled || sending}
        onChange={(event) => {
          setMessage(event.target.value);
        }}
        onKeyDown={handleKeyDown}
        rows={3}
        placeholder={disabled ? (disabledReason ?? "Sending is unavailable.") : "Ask about this application's data…"}
        style={{
          fontFamily: tokens.font.family,
          fontSize: tokens.font.size.md,
          color: tokens.color.text,
          background: tokens.color.background,
          padding: tokens.space(3),
          border: `1px solid ${tooLong ? tokens.color.danger : tokens.color.border}`,
          borderRadius: tokens.radius.sm,
          resize: "vertical",
          width: "100%",
          boxSizing: "border-box"
        }}
      />

      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: tokens.space(3) }}>
        <span style={{ fontSize: tokens.font.size.sm, color: tooLong ? tokens.color.danger : tokens.color.textMuted }}>
          {disabled && disabledReason !== undefined
            ? disabledReason
            : `${message.length} / ${MAX_MESSAGE_LENGTH}${sending ? " · waiting for the assistant…" : ""}`}
        </span>

        <Button type="submit" disabled={!canSend}>
          {sending ? "Sending…" : "Send"}
        </Button>
      </div>
    </form>
  );
};

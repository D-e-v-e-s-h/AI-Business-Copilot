"use client";

import { Button, tokens } from "@copilot/ui";

import { describeChatError } from "../../hooks/use-chat-mutations";
import { useTranscript } from "../../hooks/use-transcript";
import { MessageBubble } from "./message-bubble";

export interface TranscriptProps {
  conversationId: string;
}

/**
 * The transcript, oldest message at the top of the page and the newest page
 * shown first. See `useTranscript` for why the last page is derived client-side.
 */
export const Transcript = ({ conversationId }: TranscriptProps) => {
  const { data, error, isPending, isFetching, page, totalPages, goToPage, resetToNewest } =
    useTranscript(conversationId);

  if (error) {
    return (
      <p style={{ margin: 0, color: tokens.color.danger, fontSize: tokens.font.size.md }}>{describeChatError(error)}</p>
    );
  }

  // `useTranscript` returns a plain object rather than TanStack's discriminated
  // union, so `data` is checked explicitly instead of being narrowed by
  // `isPending` alone. This also covers the disabled-query case.
  if (isPending || data === undefined) {
    return (
      <p style={{ margin: 0, color: tokens.color.textMuted, fontSize: tokens.font.size.md }}>Loading messages…</p>
    );
  }

  const { data: messages } = data;

  return (
    <div style={{ display: "grid", gap: tokens.space(3), fontFamily: tokens.font.family }}>
      {totalPages > 1 ? (
        <div style={{ display: "flex", alignItems: "center", gap: tokens.space(2) }}>
          <Button
            variant="secondary"
            disabled={page <= 1 || isFetching}
            onClick={() => {
              goToPage(page - 1);
            }}
          >
            Earlier
          </Button>
          <span style={{ fontSize: tokens.font.size.sm, color: tokens.color.textMuted }}>
            Page {page} of {totalPages}
          </span>
          <Button
            variant="secondary"
            disabled={page >= totalPages || isFetching}
            onClick={() => {
              goToPage(page + 1);
            }}
          >
            Later
          </Button>
          {/* Re-pins to the newest page, so later turns arrive again. */}
          {page < totalPages ? (
            <Button
              variant="ghost"
              disabled={isFetching}
              onClick={() => {
                resetToNewest();
              }}
            >
              Jump to latest
            </Button>
          ) : null}
        </div>
      ) : null}

      {messages.length === 0 ? (
        <p style={{ margin: 0, color: tokens.color.textMuted, fontSize: tokens.font.size.md }}>No messages yet.</p>
      ) : (
        <div style={{ display: "grid", gap: tokens.space(3) }}>
          {messages.map((message) => (
            <MessageBubble key={message.messageId} message={message} />
          ))}
        </div>
      )}
    </div>
  );
};

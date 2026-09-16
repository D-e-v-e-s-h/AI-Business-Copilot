import { useEffect, useRef } from "react";
import { tokens } from "@copilot/ui";

import { MessageItem } from "./message-item";
import type { WidgetTurn } from "./widget-chat-state";

export interface MessageListProps {
  turns: WidgetTurn[];
  sending: boolean;
  greeting: string;
  primaryColor: string;
}

/**
 * The transcript for this session.
 *
 * Empty is the normal opening state, not an error: there is no history to load,
 * because the widget never reads one (see `widget-chat-state.ts`). So there is
 * no "loading the conversation" state either — the only pending state the widget
 * has is a turn in flight.
 */
export const MessageList = ({ turns, sending, greeting, primaryColor }: MessageListProps) => {
  const endRef = useRef<HTMLDivElement | null>(null);

  // Follows the newest turn, including the "thinking" row, so an answer arriving
  // is visible without the user scrolling for it.
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [turns.length, sending]);

  return (
    <div
      role="log"
      aria-live="polite"
      style={{
        flex: 1,
        overflowY: "auto",
        padding: tokens.space(4),
        display: "flex",
        flexDirection: "column",
        gap: tokens.space(3),
        background: tokens.color.background
      }}
    >
      {turns.length === 0 && greeting !== "" ? (
        <p style={{ margin: 0, color: tokens.color.textMuted, fontSize: tokens.font.size.md, lineHeight: 1.45 }}>
          {greeting}
        </p>
      ) : null}

      {turns.map((turn) => (
        <MessageItem key={turn.id} turn={turn} primaryColor={primaryColor} />
      ))}

      {sending ? (
        <p style={{ margin: 0, color: tokens.color.textMuted, fontSize: tokens.font.size.sm, fontStyle: "italic" }}>
          Thinking…
        </p>
      ) : null}

      <div ref={endRef} />
    </div>
  );
};

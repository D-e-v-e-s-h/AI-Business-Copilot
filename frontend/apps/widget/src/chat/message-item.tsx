import { tokens } from "@copilot/ui";

import type { WidgetTurn } from "./widget-chat-state";

export interface MessageItemProps {
  turn: WidgetTurn;
  primaryColor: string;
}

/**
 * One turn.
 *
 * `content` is rendered as **text**, never as HTML or Markdown. The architecture
 * names no renderer, and turning model output into markup on a customer's own
 * page — inside their session, next to their data — is an injection surface this
 * milestone has no mandate to open. `pre-wrap` keeps the model's line breaks
 * without interpreting anything.
 */
export const MessageItem = ({ turn, primaryColor }: MessageItemProps) => {
  const isUser = turn.sender === "USER";

  return (
    <div
      style={{
        display: "flex",
        justifyContent: isUser ? "flex-end" : "flex-start"
      }}
    >
      <div
        style={{
          maxWidth: "85%",
          padding: `${tokens.space(2)} ${tokens.space(3)}`,
          borderRadius: tokens.radius.md,
          background: isUser ? primaryColor : tokens.color.surface,
          color: isUser ? tokens.color.primaryText : tokens.color.text,
          border: isUser ? "none" : `1px solid ${tokens.color.border}`,
          fontSize: tokens.font.size.md,
          lineHeight: 1.45,
          whiteSpace: "pre-wrap",
          wordBreak: "break-word"
        }}
      >
        {turn.content}
      </div>
    </div>
  );
};

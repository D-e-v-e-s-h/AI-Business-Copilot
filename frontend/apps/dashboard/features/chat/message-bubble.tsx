import { Badge, tokens } from "@copilot/ui";
import type { ChatMessage } from "@copilot/types";

/**
 * One message.
 *
 * Three states matter, and all three are real: COMPLETED is the normal turn;
 * PENDING is an AI message the backend wrote before the workflow finished;
 * FAILED is one the backend persisted when the turn broke — most often the
 * sixty-second deadline. A FAILED message is not an absence to hide: it is the
 * record of a turn the user paid for and should be able to see.
 *
 * `content` is stored as raw Markdown or text and is rendered as **text** here.
 * No Markdown renderer is introduced: the architecture names none, and turning
 * model output into HTML is a decision with an injection surface behind it.
 */
export const MessageBubble = ({ message }: { message: ChatMessage }) => {
  const isUser = message.senderType === "USER";
  const isFailed = message.status === "FAILED";
  const isPending = message.status === "PENDING";

  return (
    <div
      style={{
        display: "flex",
        justifyContent: isUser ? "flex-end" : "flex-start",
        fontFamily: tokens.font.family
      }}
    >
      <div
        style={{
          maxWidth: "min(680px, 80%)",
          padding: tokens.space(3),
          borderRadius: tokens.radius.md,
          border: `1px solid ${isFailed ? tokens.color.danger : tokens.color.border}`,
          background: isUser ? tokens.color.surface : tokens.color.background,
          opacity: isPending ? 0.7 : 1
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: tokens.space(2),
            marginBottom: tokens.space(2),
            fontSize: tokens.font.size.sm,
            color: tokens.color.textMuted
          }}
        >
          <strong style={{ color: tokens.color.text }}>{isUser ? "You" : "Assistant"}</strong>
          <span>{new Date(message.createdAt).toLocaleTimeString()}</span>
          {isFailed ? <Badge tone="danger">FAILED</Badge> : null}
          {isPending ? <Badge>PENDING</Badge> : null}
        </div>

        {/* `pre-wrap` keeps the model's own line breaks without interpreting markup. */}
        <p
          style={{
            margin: 0,
            fontSize: tokens.font.size.md,
            color: isFailed ? tokens.color.danger : tokens.color.text,
            whiteSpace: "pre-wrap",
            wordBreak: "break-word"
          }}
        >
          {message.content}
        </p>

        {message.toolsUsed.length > 0 ? (
          <div
            style={{
              marginTop: tokens.space(2),
              display: "flex",
              flexWrap: "wrap",
              gap: tokens.space(1),
              alignItems: "center"
            }}
          >
            <span style={{ fontSize: tokens.font.size.sm, color: tokens.color.textMuted }}>Tools used:</span>
            {message.toolsUsed.map((toolId) => (
              <Badge key={toolId}>{toolId}</Badge>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
};

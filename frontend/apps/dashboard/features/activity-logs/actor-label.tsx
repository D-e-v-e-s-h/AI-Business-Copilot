"use client";

import { Badge, tokens } from "@copilot/ui";
import { SYSTEM_ACTOR_USER_ID } from "@copilot/types";

/**
 * Who acted.
 *
 * `SYSTEM` is not a user and must not read like one: the backend attributes
 * scheduler-initiated activity - report generation, which runs without a JWT -
 * to that reserved value, and a reader scanning the column for a colleague
 * should see at a glance that no colleague was involved. It is shown as a badge
 * with the reason beside it rather than as a bare id.
 *
 * Every other value is a real `userId` from the main application's token,
 * rendered as itself. There is no users endpoint to resolve it to a name, and
 * none is invented - showing the id is honest, and it is also the exact value
 * the `userId` filter takes.
 */
export const ActorLabel = ({ userId }: { userId: string }) => {
  if (userId === SYSTEM_ACTOR_USER_ID) {
    return (
      <span style={{ display: "inline-flex", alignItems: "center", gap: tokens.space(2) }}>
        <Badge tone="neutral">SYSTEM</Badge>
        <span style={{ color: tokens.color.textMuted, fontSize: tokens.font.size.sm }}>Scheduled job</span>
      </span>
    );
  }

  return <span style={{ wordBreak: "break-word" }}>{userId}</span>;
};

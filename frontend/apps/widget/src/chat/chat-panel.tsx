import type { ApiClient } from "@copilot/api-client";
import { tokens } from "@copilot/ui";

import type { ResolvedWidgetConfig } from "../types";

export interface ChatPanelProps {
  config: ResolvedWidgetConfig;
  apiClient: ApiClient;
}

/**
 * Placeholder for the chat interface.
 *
 * Milestone 41 stops here on purpose: full chat means conversation state,
 * message history, `POST /api/chat/applications/:applicationId/messages`,
 * pending/failed message states and error rendering, which is a feature
 * milestone of its own. The props it will need are already threaded through, so
 * that milestone changes this file and nothing above it.
 */
export const ChatPanel = ({ config }: ChatPanelProps) => (
  <div
    style={{
      padding: tokens.space(4),
      display: "grid",
      gap: tokens.space(2),
      fontFamily: tokens.font.family,
      fontSize: tokens.font.size.md,
      color: tokens.color.text
    }}
  >
    <p style={{ margin: 0, fontWeight: 600 }}>AI Business Copilot</p>
    <p style={{ margin: 0, color: tokens.color.textMuted }}>
      Widget shell is mounted and isolated. Chat is not implemented yet.
    </p>
    <p style={{ margin: 0, color: tokens.color.textMuted, fontSize: tokens.font.size.sm }}>
      applicationId: {config.applicationId}
    </p>
  </div>
);

import { useState } from "react";
import type { ChatApi } from "@copilot/api-client";
import { tokens } from "@copilot/ui";

import { ChatPanel } from "../chat/chat-panel";
import { useWidgetChat } from "../chat/use-widget-chat";
import type { ResolvedWidgetConfig } from "../types";
import { Launcher } from "./launcher";

export interface WidgetRootProps {
  config: ResolvedWidgetConfig;
  chatApi: ChatApi;
}

/**
 * The widget's React root, rendered inside the Shadow DOM.
 *
 * Positioning lives here rather than on the host element so that both corners
 * the config allows are handled in one place.
 *
 * The chat state is held here, above the open/close toggle, so that closing the
 * panel keeps the session's transcript and its conversation id. Under the
 * Milestone 45 session-scoped decision there is no server-side history to
 * recover, so losing it on a close would lose it for good.
 */
export const WidgetRoot = ({ config, chatApi }: WidgetRootProps) => {
  const [open, setOpen] = useState(config.defaultOpen);
  const chat = useWidgetChat(chatApi, config.applicationId, config.onError);

  const horizontal = config.position === "bottom-left" ? { left: "24px" } : { right: "24px" };

  return (
    <div
      lang={config.locale}
      style={{
        position: "fixed",
        bottom: "24px",
        ...horizontal,
        display: "flex",
        flexDirection: "column",
        alignItems: config.position === "bottom-left" ? "flex-start" : "flex-end",
        gap: tokens.space(3),
        fontFamily: tokens.font.family
      }}
    >
      {open ? (
        <div
          style={{
            width: "min(380px, calc(100vw - 48px))",
            height: "min(560px, calc(100vh - 120px))",
            display: "flex",
            flexDirection: "column",
            overflow: "hidden",
            background: tokens.color.background,
            border: `1px solid ${tokens.color.border}`,
            borderRadius: tokens.radius.lg,
            boxShadow: "0 12px 32px rgba(20, 22, 26, 0.22)"
          }}
        >
          <ChatPanel
            config={config}
            chat={chat}
            onClose={() => {
              setOpen(false);
            }}
          />
        </div>
      ) : null}

      <Launcher
        open={open}
        primaryColor={config.primaryColor}
        label={config.launcherLabel}
        onToggle={() => {
          setOpen((previous) => !previous);
        }}
      />
    </div>
  );
};

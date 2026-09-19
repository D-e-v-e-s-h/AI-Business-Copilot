import { useState } from "react";
import type { ChatApi } from "@copilot/api-client";
import { tokens } from "@copilot/ui";

import { ChatPanel } from "../chat/chat-panel";
import { ChatPanelFallback } from "../chat/chat-panel-fallback";
import { useWidgetChat } from "../chat/use-widget-chat";
import type { ResolvedWidgetConfig } from "../types";
import { Launcher } from "./launcher";
import { WidgetErrorBoundary } from "./widget-error-boundary";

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
          {/*
            * The inner boundary (Milestone 58). Scoped to `ChatPanel` and not to
            * the whole widget, which is what makes the degraded state usable:
            * the frame above, the `Launcher` below and the chat state held in
            * this component all survive a crash inside the panel, so the user
            * can still close it — and closing unmounts this boundary, so
            * reopening builds a clean one with no reset API involved.
            */}
          <WidgetErrorBoundary
            fallback={
              <ChatPanelFallback
                title={config.title}
                primaryColor={config.primaryColor}
                onClose={() => {
                  setOpen(false);
                }}
              />
            }
          >
            <ChatPanel
              config={config}
              chat={chat}
              onClose={() => {
                setOpen(false);
              }}
            />
          </WidgetErrorBoundary>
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

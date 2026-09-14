import { useState } from "react";
import type { ApiClient } from "@copilot/api-client";
import { tokens } from "@copilot/ui";

import { ChatPanel } from "../chat/chat-panel";
import type { ResolvedWidgetConfig } from "../types";
import { Launcher } from "./launcher";

export interface WidgetRootProps {
  config: ResolvedWidgetConfig;
  apiClient: ApiClient;
}

/**
 * The widget's React root, rendered inside the Shadow DOM.
 *
 * Positioning lives here rather than on the host element so that both corners
 * the config allows are handled in one place.
 */
export const WidgetRoot = ({ config, apiClient }: WidgetRootProps) => {
  const [open, setOpen] = useState(false);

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
            width: "min(360px, calc(100vw - 48px))",
            maxHeight: "min(520px, calc(100vh - 120px))",
            overflowY: "auto",
            background: tokens.color.background,
            border: `1px solid ${tokens.color.border}`,
            borderRadius: tokens.radius.lg,
            boxShadow: "0 12px 32px rgba(20, 22, 26, 0.22)"
          }}
        >
          <ChatPanel config={config} apiClient={apiClient} />
        </div>
      ) : null}

      <Launcher
        open={open}
        primaryColor={config.primaryColor}
        onToggle={() => {
          setOpen((previous) => !previous);
        }}
      />
    </div>
  );
};

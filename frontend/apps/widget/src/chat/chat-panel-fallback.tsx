import { tokens } from "@copilot/ui";

import { WIDGET_RENDER_FAILURE } from "./describe-error";
import { PanelHeader } from "./panel-header";

export interface ChatPanelFallbackProps {
  title: string;
  primaryColor: string;
  onClose: () => void;
}

/**
 * What the panel shows when `ChatPanel` itself failed to render (Milestone 58).
 *
 * It reuses `PanelHeader` rather than drawing its own chrome, which is what makes
 * the close control real: the same button, with the same accessible name, wired
 * to the same `onClose` the working panel uses. `canStartNew` is false because
 * "New chat" resets conversation state, and this panel has no working chat to
 * reset — closing is the only action that means anything here.
 *
 * The frame around it belongs to `WidgetRoot` and is unaffected: the panel keeps
 * its size, border and shadow, so a crash degrades to a panel with one sentence
 * in it rather than to a collapsed or half-drawn box.
 *
 * `role="alert"` matches how `ChatPanel` announces a failed turn, so a screen
 * reader is told rather than left with a silently changed panel.
 *
 * Nothing about the error is available here by construction — see
 * `components/widget-error-boundary.tsx`, which stores no error and passes none
 * to its fallback.
 */
export const ChatPanelFallback = ({ title, primaryColor, onClose }: ChatPanelFallbackProps) => (
  <>
    <PanelHeader
      title={title}
      primaryColor={primaryColor}
      canStartNew={false}
      onStartNew={() => {
        /* unreachable: canStartNew is false, so the control is not rendered */
      }}
      onClose={onClose}
    />

    <div
      role="alert"
      style={{
        flexGrow: 1,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: tokens.space(5),
        margin: 0,
        color: tokens.color.textMuted,
        fontFamily: tokens.font.family,
        fontSize: tokens.font.size.sm,
        lineHeight: 1.5,
        textAlign: "center"
      }}
    >
      {WIDGET_RENDER_FAILURE}
    </div>
  </>
);

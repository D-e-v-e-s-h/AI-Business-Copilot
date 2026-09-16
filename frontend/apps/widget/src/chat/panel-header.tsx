import { tokens } from "@copilot/ui";

export interface PanelHeaderProps {
  title: string;
  primaryColor: string;
  /** Hidden until there is something to reset, so it never reads as the only action. */
  canStartNew: boolean;
  onStartNew: () => void;
  onClose: () => void;
}

const actionStyle = {
  border: "none",
  background: "transparent",
  color: tokens.color.primaryText,
  cursor: "pointer",
  fontFamily: tokens.font.family,
  fontSize: tokens.font.size.sm,
  padding: tokens.space(1),
  borderRadius: tokens.radius.sm
} as const;

export const PanelHeader = ({ title, primaryColor, canStartNew, onStartNew, onClose }: PanelHeaderProps) => (
  <header
    style={{
      display: "flex",
      alignItems: "center",
      justifyContent: "space-between",
      gap: tokens.space(2),
      padding: `${tokens.space(3)} ${tokens.space(4)}`,
      background: primaryColor,
      color: tokens.color.primaryText
    }}
  >
    <h2 style={{ margin: 0, fontSize: tokens.font.size.lg, fontWeight: 600 }}>{title}</h2>

    <div style={{ display: "flex", alignItems: "center", gap: tokens.space(1) }}>
      {canStartNew ? (
        <button type="button" onClick={onStartNew} style={actionStyle}>
          New chat
        </button>
      ) : null}

      <button type="button" onClick={onClose} aria-label="Close" style={{ ...actionStyle, fontSize: "18px" }}>
        ×
      </button>
    </div>
  </header>
);

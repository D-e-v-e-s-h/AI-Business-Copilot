import { tokens } from "@copilot/ui";

export interface LauncherProps {
  open: boolean;
  primaryColor: string;
  label: string;
  onToggle: () => void;
}

/** The floating chat launcher. */
export const Launcher = ({ open, primaryColor, label, onToggle }: LauncherProps) => (
  <button
    type="button"
    onClick={onToggle}
    aria-expanded={open}
    aria-label={open ? `Close ${label}` : `Open ${label}`}
    title={label}
    style={{
      width: "56px",
      height: "56px",
      borderRadius: "50%",
      border: "none",
      background: primaryColor,
      color: "#ffffff",
      fontFamily: tokens.font.family,
      fontSize: "22px",
      lineHeight: "56px",
      cursor: "pointer",
      boxShadow: "0 6px 20px rgba(20, 22, 26, 0.25)"
    }}
  >
    {open ? "×" : "✦"}
  </button>
);

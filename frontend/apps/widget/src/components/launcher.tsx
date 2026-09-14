import { tokens } from "@copilot/ui";

export interface LauncherProps {
  open: boolean;
  primaryColor: string;
  onToggle: () => void;
}

/** The floating chat launcher. */
export const Launcher = ({ open, primaryColor, onToggle }: LauncherProps) => (
  <button
    type="button"
    onClick={onToggle}
    aria-expanded={open}
    aria-label={open ? "Close AI Business Copilot" : "Open AI Business Copilot"}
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

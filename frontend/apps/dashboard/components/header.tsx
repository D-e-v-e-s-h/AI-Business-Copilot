import { Badge, tokens } from "@copilot/ui";

/**
 * Header, Company Context and User Menu from the canvas's Dashboard Layout.
 *
 * All three are placeholders. Company and user come from the verified JWT the
 * backend reads, and this app has no token yet by design, so nothing here
 * displays a real identity - and nothing here may fabricate one.
 */
export const Header = () => (
  <header
    style={{
      display: "flex",
      alignItems: "center",
      justifyContent: "space-between",
      gap: tokens.space(4),
      padding: `${tokens.space(3)} ${tokens.space(5)}`,
      borderBottom: `1px solid ${tokens.color.border}`,
      background: tokens.color.background
    }}
  >
    {/* Company Context */}
    <div style={{ fontSize: tokens.font.size.md, color: tokens.color.textMuted }}>
      Company context <Badge>from JWT</Badge>
    </div>

    {/* User Menu */}
    <div style={{ fontSize: tokens.font.size.md, color: tokens.color.textMuted }}>
      User menu <Badge>not signed in</Badge>
    </div>
  </header>
);

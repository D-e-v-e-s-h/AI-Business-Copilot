import Link from "next/link";
import { tokens } from "@copilot/ui";

/**
 * The nine dashboard sections named in the canvas's monorepo tree. Placeholder
 * navigation only - no feature is implemented in this milestone.
 *
 * Note `applications` rather than `integrations`: the canvas names the route
 * `applications/`, while the backend resource it will read is
 * `/api/integrations`. The route name follows the canvas.
 */
export const NAV_ITEMS = [
  { href: "/dashboard", label: "Dashboard" },
  { href: "/applications", label: "Applications" },
  { href: "/chat", label: "Chat" },
  { href: "/reports", label: "Reports" },
  { href: "/analytics", label: "Analytics" },
  { href: "/activity-logs", label: "Activity Logs" },
  { href: "/notifications", label: "Notifications" },
  { href: "/access-control", label: "Access Control" },
  { href: "/settings", label: "Settings" }
] as const;

export const Sidebar = () => (
  <nav
    aria-label="Dashboard sections"
    style={{
      width: "220px",
      flexShrink: 0,
      borderRight: `1px solid ${tokens.color.border}`,
      background: tokens.color.surface,
      padding: tokens.space(4)
    }}
  >
    <p style={{ margin: `0 0 ${tokens.space(4)}`, fontWeight: 600, fontSize: tokens.font.size.md }}>
      AI Business Copilot
    </p>
    <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: tokens.space(1) }}>
      {NAV_ITEMS.map((item) => (
        <li key={item.href}>
          <Link
            href={item.href}
            style={{
              display: "block",
              padding: `${tokens.space(2)} ${tokens.space(2)}`,
              borderRadius: tokens.radius.sm,
              color: tokens.color.text,
              textDecoration: "none",
              fontSize: tokens.font.size.md
            }}
          >
            {item.label}
          </Link>
        </li>
      ))}
    </ul>
  </nav>
);

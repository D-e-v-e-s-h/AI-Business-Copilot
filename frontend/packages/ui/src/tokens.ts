/**
 * Design tokens.
 *
 * Deliberately plain values with no styling framework behind them: neither the
 * canvas nor PROJECT_CONTEXT.md names one, and picking Tailwind, CSS Modules or
 * a CSS-in-JS runtime here would be an architectural decision this milestone
 * has no mandate to make. Components below style themselves with inline style
 * objects, which work identically in a Next.js Server Component, a Client
 * Component and inside the widget's Shadow DOM.
 */

export const tokens = {
  color: {
    background: "#ffffff",
    surface: "#f7f8fa",
    border: "#e2e5ea",
    text: "#14161a",
    textMuted: "#5c6470",
    primary: "#2f5bea",
    primaryText: "#ffffff",
    danger: "#c0392b",
    success: "#1e8e5a"
  },
  radius: {
    sm: "4px",
    md: "8px",
    lg: "12px"
  },
  space: (steps: number): string => `${steps * 4}px`,
  font: {
    family:
      "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif",
    size: {
      sm: "12px",
      md: "14px",
      lg: "16px",
      xl: "20px"
    }
  }
} as const;

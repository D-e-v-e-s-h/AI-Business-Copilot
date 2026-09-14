import type { CSSProperties, ReactNode } from "react";

import { tokens } from "./tokens";

export interface CardProps {
  title?: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  style?: CSSProperties;
}

/**
 * Server-safe: no state, no handlers, no "use client" directive, so a Next.js
 * Server Component can render it without opting the tree into the client.
 */
export const Card = ({ title, description, children, style }: CardProps) => (
  <section
    style={{
      fontFamily: tokens.font.family,
      color: tokens.color.text,
      background: tokens.color.background,
      border: `1px solid ${tokens.color.border}`,
      borderRadius: tokens.radius.md,
      padding: tokens.space(4),
      ...style
    }}
  >
    {title !== undefined ? (
      <h2 style={{ margin: 0, fontSize: tokens.font.size.lg, fontWeight: 600 }}>{title}</h2>
    ) : null}
    {description !== undefined ? (
      <p style={{ margin: `${tokens.space(2)} 0 0`, fontSize: tokens.font.size.md, color: tokens.color.textMuted }}>
        {description}
      </p>
    ) : null}
    {children !== undefined ? <div style={{ marginTop: tokens.space(3) }}>{children}</div> : null}
  </section>
);

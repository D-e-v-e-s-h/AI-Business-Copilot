import type { ReactNode } from "react";

import { tokens } from "./tokens";

export type BadgeTone = "neutral" | "success" | "danger";

export interface BadgeProps {
  tone?: BadgeTone;
  children?: ReactNode;
}

const toneColor: Record<BadgeTone, string> = {
  neutral: tokens.color.textMuted,
  success: tokens.color.success,
  danger: tokens.color.danger
};

export const Badge = ({ tone = "neutral", children }: BadgeProps) => (
  <span
    style={{
      fontFamily: tokens.font.family,
      fontSize: tokens.font.size.sm,
      color: toneColor[tone],
      border: `1px solid ${toneColor[tone]}`,
      borderRadius: tokens.radius.sm,
      padding: `2px ${tokens.space(2)}`,
      display: "inline-block",
      lineHeight: 1.6
    }}
  >
    {children}
  </span>
);

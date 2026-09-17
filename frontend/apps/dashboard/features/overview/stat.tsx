"use client";

import type { ReactNode } from "react";
import { tokens } from "@copilot/ui";

/**
 * One number and its label.
 *
 * `value` is `null` when the query behind it is still in flight and `undefined`
 * when it failed while its neighbours succeeded - the partial state the tile
 * stays open for. The two read differently on purpose: "…" is a figure on its
 * way, "—" is a figure that did not arrive, and neither may be mistaken for a
 * count of zero.
 */
export interface StatProps {
  label: string;
  value: number | null | undefined;
}

export const Stat = ({ label, value }: StatProps) => (
  <div style={{ display: "grid", gap: tokens.space(1) }}>
    <span style={{ fontSize: "28px", fontWeight: 600, lineHeight: 1.1, color: tokens.color.text }}>
      {value === null ? "…" : value === undefined ? "—" : value.toLocaleString()}
    </span>
    <span style={{ fontSize: tokens.font.size.sm, color: tokens.color.textMuted }}>{label}</span>
  </div>
);

export const StatRow = ({ children }: { children: ReactNode }) => (
  <div style={{ display: "flex", flexWrap: "wrap", gap: `${tokens.space(3)} ${tokens.space(6)}` }}>{children}</div>
);

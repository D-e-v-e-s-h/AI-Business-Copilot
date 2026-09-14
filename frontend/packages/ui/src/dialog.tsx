"use client";

import type { ReactNode } from "react";

import { tokens } from "./tokens";

export interface DialogProps {
  open: boolean;
  title?: ReactNode;
  onClose: () => void;
  children?: ReactNode;
}

/**
 * Renders in place rather than through a portal: a portal targets
 * `document.body`, which is outside the widget's Shadow DOM and would leak the
 * dialog into the customer's page. Keeping it inline lets the same component
 * serve both the dashboard and the widget.
 */
export const Dialog = ({ open, title, onClose, children }: DialogProps) => {
  if (!open) {
    return null;
  }

  return (
    <div
      role="presentation"
      onClick={onClose}
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(20, 22, 26, 0.45)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 1000
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        onClick={(event) => {
          event.stopPropagation();
        }}
        style={{
          fontFamily: tokens.font.family,
          color: tokens.color.text,
          background: tokens.color.background,
          border: `1px solid ${tokens.color.border}`,
          borderRadius: tokens.radius.lg,
          padding: tokens.space(5),
          minWidth: "320px",
          maxWidth: "min(560px, 90vw)"
        }}
      >
        {title !== undefined ? (
          <h2 style={{ margin: `0 0 ${tokens.space(3)}`, fontSize: tokens.font.size.lg, fontWeight: 600 }}>{title}</h2>
        ) : null}
        {children}
      </div>
    </div>
  );
};

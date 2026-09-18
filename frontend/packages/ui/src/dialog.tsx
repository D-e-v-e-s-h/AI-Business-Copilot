"use client";

import { useId, type ReactNode } from "react";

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
 *
 * The heading is wired to the dialog through `aria-labelledby`, so the dialog
 * has an accessible name. Without it `role="dialog"` plus `aria-modal="true"` is
 * announced as an unnamed dialog, and the reader is told one has opened but not
 * which. `useId` rather than a fixed id, because two dialogs can be mounted at
 * once — every conversation row in the dashboard renders its own pair — and a
 * duplicated id would point every one of them at the first heading in the
 * document.
 */
export const Dialog = ({ open, title, onClose, children }: DialogProps) => {
  // Before the early return: a hook cannot run conditionally, and this one is
  // cheap enough that a closed dialog paying for it does not matter.
  const titleId = useId();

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
        // Only when there is a heading to point at; an empty `aria-labelledby`
        // would name the dialog "" rather than leave it unnamed.
        {...(title === undefined ? {} : { "aria-labelledby": titleId })}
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
          <h2
            id={titleId}
            style={{ margin: `0 0 ${tokens.space(3)}`, fontSize: tokens.font.size.lg, fontWeight: 600 }}
          >
            {title}
          </h2>
        ) : null}
        {children}
      </div>
    </div>
  );
};

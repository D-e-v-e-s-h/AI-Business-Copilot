"use client";

import type { ReactNode } from "react";
import { Button, Dialog, tokens } from "@copilot/ui";

/**
 * The confirmation shape Milestone 44 inlines twice in `conversation-actions`,
 * generalised here because this section needs it three times: delete one,
 * mark all read, delete all.
 *
 * Built entirely from the existing `@copilot/ui` `Dialog` and `Button` - the
 * architecture names six shared components and all six already exist, so no new
 * one is added.
 *
 * The parent owns `open` and closes the dialog from the mutation's `onSuccess`,
 * which means a failure leaves it open with the error toast beside it rather
 * than dismissing the dialog and the context for what just failed.
 */
export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  /** What will happen, in the user's terms. Rendered above the buttons. */
  children: ReactNode;
  confirmLabel: string;
  pendingLabel: string;
  isPending: boolean;
  onConfirm: () => void;
  onClose: () => void;
}

export const ConfirmDialog = ({
  open,
  title,
  children,
  confirmLabel,
  pendingLabel,
  isPending,
  onConfirm,
  onClose
}: ConfirmDialogProps) => (
  <Dialog open={open} title={title} onClose={onClose}>
    <div style={{ display: "grid", gap: tokens.space(3), fontFamily: tokens.font.family }}>
      <div style={{ fontSize: tokens.font.size.md, color: tokens.color.textMuted }}>{children}</div>

      <div style={{ display: "flex", gap: tokens.space(2) }}>
        <Button disabled={isPending} onClick={onConfirm}>
          {isPending ? pendingLabel : confirmLabel}
        </Button>
        <Button variant="secondary" disabled={isPending} onClick={onClose}>
          Cancel
        </Button>
      </div>
    </div>
  </Dialog>
);

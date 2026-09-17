"use client";

import { useState } from "react";
import { Button, tokens } from "@copilot/ui";
import type { Notification } from "@copilot/types";

import { useDeleteNotification, useMarkNotificationRead } from "../../hooks/use-notification-mutations";
import { ConfirmDialog } from "./confirm-dialog";

/**
 * The two per-notification routes.
 *
 * Each row mounts its own pair of mutations, so a pending state belongs to the
 * row that started it - no `variables?.id` comparison is needed to tell which
 * button should say "Deleting…".
 *
 * Neither button is hidden when the reader lacks the permission for it: this
 * dashboard does not keep a copy of the backend's permission vocabulary, so the
 * request is made and the backend's 403 is reported.
 */
const MESSAGE_PREVIEW_LENGTH = 80;

const preview = (message: string): string =>
  message.length <= MESSAGE_PREVIEW_LENGTH ? message : `${message.slice(0, MESSAGE_PREVIEW_LENGTH)}…`;

export interface NotificationActionsProps {
  notification: Notification;
}

export const NotificationActions = ({ notification }: NotificationActionsProps) => {
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  const markRead = useMarkNotificationRead();
  const remove = useDeleteNotification();

  const busy = markRead.isPending || remove.isPending;

  return (
    <>
      <div style={{ display: "flex", flexWrap: "wrap", gap: tokens.space(2) }}>
        {/* Nothing to do for a notification that is already read, and the
            backend has no route to mark one unread again. */}
        {notification.isRead ? null : (
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() => {
              markRead.mutate(notification.notificationId);
            }}
          >
            {markRead.isPending ? "Marking…" : "Mark read"}
          </Button>
        )}

        <Button
          variant="secondary"
          disabled={busy}
          onClick={() => {
            setConfirmingDelete(true);
          }}
        >
          Delete
        </Button>
      </div>

      <ConfirmDialog
        open={confirmingDelete}
        title="Delete this notification?"
        confirmLabel="Delete"
        pendingLabel="Deleting…"
        isPending={remove.isPending}
        onConfirm={() => {
          // No `onSuccess` here: the invalidation unmounts this row, and
          // TanStack drops a `mutate()` callback once its component has no
          // listeners. The dialog goes with the row; a *failed* delete leaves
          // both mounted, so the dialog stays open beside its error toast.
          remove.mutate(notification.notificationId);
        }}
        onClose={() => {
          setConfirmingDelete(false);
        }}
      >
        <p style={{ margin: 0 }}>
          {/* Plain text, never Markdown or HTML: the message is rendered by the
              backend and this dashboard does not interpret backend strings. */}
          &ldquo;{preview(notification.message)}&rdquo; will be permanently deleted. This cannot be undone.
        </p>
      </ConfirmDialog>
    </>
  );
};

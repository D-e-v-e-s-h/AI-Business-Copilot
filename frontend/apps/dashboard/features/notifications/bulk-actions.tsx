"use client";

import { useState } from "react";
import { Button, tokens } from "@copilot/ui";

import { useDeleteAllNotifications, useMarkAllNotificationsRead } from "../../hooks/use-notification-mutations";
import { ConfirmDialog } from "./confirm-dialog";
import type { NotificationFilter } from "./notification-states";

/**
 * The two collection-wide routes.
 *
 * Both act on **every notification the reader owns** - not the page, and not
 * what the filter currently shows. The backend's DTOs for them are
 * `z.object({}).strict()`: there is no filter to pass and passing one is a 400.
 * Both dialogs say so in as many words, because a reader looking at a filtered
 * list of three rows will otherwise assume a button above that list applies to
 * those three.
 */
export interface BulkActionsProps {
  /** Collection-wide, so this guard is correct under any filter. */
  unreadCount: number;
  /** The **filtered** total, which is why it alone cannot gate "Delete all". */
  total: number;
  filter: NotificationFilter;
  isFetching: boolean;
}

export const BulkActions = ({ unreadCount, total, filter, isFetching }: BulkActionsProps) => {
  const [confirmingReadAll, setConfirmingReadAll] = useState(false);
  const [confirmingDeleteAll, setConfirmingDeleteAll] = useState(false);

  const markAllRead = useMarkAllNotificationsRead();
  const deleteAll = useDeleteAllNotifications();

  const busy = markAllRead.isPending || deleteAll.isPending || isFetching;

  /**
   * `unreadCount` is collection-wide, so it gates "Mark all read" correctly
   * whatever the filter is.
   *
   * `total` is not: under `unread` or `read` it counts only the matching rows,
   * so an empty filtered page says nothing about whether there is anything to
   * clear. Disabling on it would leave a reader filtered to "unread", with none
   * unread, unable to clear the read notifications they can see by switching
   * back. So "Delete all" is only disabled where emptiness is actually
   * provable - the unfiltered listing - and everywhere else the backend answers
   * a harmless `deletedCount: 0`.
   */
  const collectionIsProvablyEmpty = filter === "any" && total === 0;

  return (
    <>
      <div style={{ display: "flex", flexWrap: "wrap", gap: tokens.space(2) }}>
        <Button
          variant="secondary"
          disabled={busy || unreadCount === 0}
          onClick={() => {
            setConfirmingReadAll(true);
          }}
        >
          Mark all read
        </Button>

        <Button
          variant="secondary"
          disabled={busy || collectionIsProvablyEmpty}
          onClick={() => {
            setConfirmingDeleteAll(true);
          }}
        >
          Delete all
        </Button>
      </div>

      <ConfirmDialog
        open={confirmingReadAll}
        title="Mark all notifications as read?"
        confirmLabel="Mark all read"
        pendingLabel="Marking…"
        isPending={markAllRead.isPending}
        onConfirm={() => {
          markAllRead.mutate(undefined, {
            onSuccess: () => {
              setConfirmingReadAll(false);
            }
          });
        }}
        onClose={() => {
          setConfirmingReadAll(false);
        }}
      >
        <p style={{ margin: 0 }}>
          This marks <strong>all {unreadCount} of your unread notifications</strong> as read — every one you own, not
          only the ones shown by the current filter.
        </p>
      </ConfirmDialog>

      <ConfirmDialog
        open={confirmingDeleteAll}
        title="Delete all notifications?"
        confirmLabel="Delete all"
        pendingLabel="Deleting…"
        isPending={deleteAll.isPending}
        onConfirm={() => {
          // This component stays mounted through the clear, so its callback
          // does run. The page itself is corrected by the workspace from the
          // pagination that comes back.
          deleteAll.mutate(undefined, {
            onSuccess: () => {
              setConfirmingDeleteAll(false);
            }
          });
        }}
        onClose={() => {
          setConfirmingDeleteAll(false);
        }}
      >
        <p style={{ margin: 0 }}>
          This permanently deletes <strong>every notification you own</strong> — not only the ones shown by the current
          filter. They are removed, not archived, and <strong>this cannot be undone</strong>.
        </p>
      </ConfirmDialog>
    </>
  );
};

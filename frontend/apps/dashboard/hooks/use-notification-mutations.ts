"use client";

import { useMutation, useQueryClient, type UseMutationResult } from "@tanstack/react-query";
import { ApiError } from "@copilot/api-client";
import type { DeleteAllNotificationsResult, MarkAllNotificationsReadResult, Notification } from "@copilot/types";

import { useToast } from "../providers/toast-provider";
import { queryKeys } from "./query-keys";
import { toErrorMessage } from "./use-application-mutations";
import { useNotificationsApi } from "./use-notifications-api";

/**
 * The write half of Notifications — four of the six routes. There is no create:
 * the backend's trigger table is labelled "Internal (Not Exposed)", so
 * notifications are written by business operations, never by a client.
 *
 * Two things are handled once here rather than at each call site: every success
 * invalidates the notification cache, and every failure becomes a toast carrying
 * the backend's own message and the request id it logged the failure under. The
 * one message not taken verbatim is a 403 - the backend's is the bare word
 * "Forbidden", which names neither what is missing nor where to get it.
 *
 * **Unlike every other feature in this dashboard, nothing is excluded from that
 * toast.** Elsewhere a `VALIDATION_ERROR` is suppressed because a form renders
 * it against the field that caused it; this section has no form and no field, so
 * suppressing one would lose it entirely. A `CONFLICT` is not special-cased
 * either: no notification route returns 409, and inventing a surface for one
 * would be inventing backend behaviour.
 *
 * There are no optimistic updates. Every count the user is shown comes from the
 * backend's own response, never from arithmetic done here.
 */

const requestIdOf = (error: unknown): string | null => (error instanceof ApiError ? error.requestId : null);

const isNotFound = (error: unknown): boolean => error instanceof ApiError && error.status === 404;

const isForbidden = (error: unknown): boolean => error instanceof ApiError && error.status === 403;

/**
 * The backend answers a refused write with the bare word "Forbidden" - true,
 * but it tells the reader neither what they are missing nor where it comes
 * from. The listing's access panel already names its permission, so a failed
 * write names its own, from the backend's own route table: `notification:update`
 * guards both mark-read rows and `notification:delete` both delete rows.
 *
 * This is copy, not a check. Nothing here decides whether the request is
 * allowed, and no permission is hidden from the UI on the strength of it - the
 * request is always made and the backend always decides.
 */
const forbiddenMessage = (permission: string): string =>
  `Your role does not include ${permission}, so that could not be done. An administrator whose role holds it can grant it under Access Control.`;

const plural = (count: number, singular: string): string => `${count} ${singular}${count === 1 ? "" : "s"}`;

const useNotificationMutation = <TVariables, TResult>(
  mutationFn: (variables: TVariables) => Promise<TResult>,
  options: {
    /** The backend permission guarding this route, named in its 403 copy. */
    permission: string;
    successMessage?: (result: TResult, variables: TVariables) => string | null;
  }
): UseMutationResult<TResult, unknown, TVariables> => {
  const queryClient = useQueryClient();
  const { showToast } = useToast();

  // Every write moves the listing *and* the unread count, which arrive from the
  // same route: a read flips a row and decrements the count, a delete changes
  // the total and therefore which page every remaining row sits on. So the whole
  // namespace goes, and nothing outside it does — a notification write changes
  // no report, role, application or analytics document.
  const invalidateNotifications = async (): Promise<void> => {
    await queryClient.invalidateQueries({ queryKey: queryKeys.notifications.all });
  };

  return useMutation({
    mutationFn,
    onSuccess: async (result, variables) => {
      await invalidateNotifications();

      const message = options.successMessage?.(result, variables);

      if (message !== null && message !== undefined) {
        showToast({ tone: "success", message });
      }
    },
    onError: async (error) => {
      // A 404 means the row is already gone — deleted in another tab, or on
      // another device. `onSuccess` never runs for it, so the refetch that makes
      // the stale row disappear has to happen here.
      if (isNotFound(error)) {
        await invalidateNotifications();
      }

      showToast({
        tone: "error",
        message: isForbidden(error) ? forbiddenMessage(options.permission) : toErrorMessage(error),
        requestId: requestIdOf(error)
      });
    }
  });
};

/**
 * No success toast: the row visibly flips to READ and the unread count drops,
 * so a toast would narrate something already on screen — and one per row click
 * is noise rather than feedback.
 */
export const useMarkNotificationRead = (): UseMutationResult<Notification, unknown, string> => {
  const api = useNotificationsApi();

  return useNotificationMutation(async (notificationId: string) => api.markRead(notificationId), {
    permission: "notification:update"
  });
};

/**
 * Every unread notification the caller owns — **not** the page, and not what the
 * current filter shows. The count in the toast is the backend's `updatedCount`.
 */
export const useMarkAllNotificationsRead = (): UseMutationResult<MarkAllNotificationsReadResult, unknown, void> => {
  const api = useNotificationsApi();

  return useNotificationMutation(async () => api.markAllRead(), {
    permission: "notification:update",
    successMessage: (result) =>
      result.updatedCount === 0
        ? "Everything was already read."
        : `${plural(result.updatedCount, "notification")} marked as read.`
  });
};

export const useDeleteNotification = (): UseMutationResult<Notification, unknown, string> => {
  const api = useNotificationsApi();

  return useNotificationMutation(async (notificationId: string) => api.remove(notificationId), {
    permission: "notification:delete",
    successMessage: () => "Notification deleted."
  });
};

/**
 * A hard delete of the caller's entire collection — the documents are removed,
 * not flagged, and no filter narrows it.
 */
export const useDeleteAllNotifications = (): UseMutationResult<DeleteAllNotificationsResult, unknown, void> => {
  const api = useNotificationsApi();

  return useNotificationMutation(async () => api.removeAll(), {
    permission: "notification:delete",
    successMessage: (result) =>
      result.deletedCount === 0 ? "There was nothing to clear." : `${plural(result.deletedCount, "notification")} deleted.`
  });
};

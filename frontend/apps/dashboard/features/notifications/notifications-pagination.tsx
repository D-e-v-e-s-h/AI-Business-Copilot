"use client";

import { Button, tokens } from "@copilot/ui";
import type { ApiPagination } from "@copilot/types";

/**
 * Renders from the `pagination` block the notifications listing sends, which is
 * why that call uses the client's `envelope` mode - unwrapping to `data` would
 * leave nothing to page with, and would discard `unreadCount` besides.
 *
 * `total` here is the **filtered** total, so the wording says "matching" rather
 * than claiming a size for the whole collection. The unread count, which is
 * collection-wide, is shown separately and deliberately does not live here.
 *
 * The displayed page comes from the caller's state rather than from
 * `pagination.page`, which is the one way this pager differs from the four
 * before it. `pagination` is whatever response is currently on screen, and while
 * the next page loads that is still the *previous* one - so reading the number
 * out of it means the pager says "Page 1 of 3" during the fetch for page 2, and
 * "Page 3 of 2" for the frame after the last row of the last page is deleted.
 * The requested page is the honest answer to "where am I", and it is the value
 * driving the query.
 */
export interface NotificationsPaginationProps {
  /** The page being requested - the state that drives the query. */
  page: number;
  pagination: ApiPagination;
  isFetching: boolean;
  onPageChange: (page: number) => void;
}

export const NotificationsPagination = ({
  page,
  pagination,
  isFetching,
  onPageChange
}: NotificationsPaginationProps) => {
  const { totalPages, total } = pagination;

  if (total === 0) {
    return null;
  }

  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: tokens.space(3),
        marginTop: tokens.space(4),
        fontFamily: tokens.font.family,
        fontSize: tokens.font.size.md,
        color: tokens.color.textMuted
      }}
    >
      <span>
        Page {page} of {Math.max(totalPages, 1)} · {total} matching notification{total === 1 ? "" : "s"}
      </span>

      <span style={{ display: "flex", gap: tokens.space(2) }}>
        <Button
          variant="secondary"
          disabled={page <= 1 || isFetching}
          onClick={() => {
            onPageChange(page - 1);
          }}
        >
          Previous
        </Button>
        <Button
          variant="secondary"
          disabled={page >= totalPages || isFetching}
          onClick={() => {
            onPageChange(page + 1);
          }}
        >
          Next
        </Button>
      </span>
    </div>
  );
};

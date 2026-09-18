"use client";

import { Button, tokens } from "@copilot/ui";
import type { ApiPagination } from "@copilot/types";

export interface ApplicationsPaginationProps {
  /** The page being requested — the state that drives the query. */
  page: number;
  pagination: ApiPagination;
  isFetching: boolean;
  onPageChange: (page: number) => void;
}

/**
 * Renders from the `pagination` block the backend sends, which is why the list
 * call uses the client's `envelope` mode — unwrapping to `data` would leave
 * nothing to page with.
 *
 * The displayed page comes from the caller's state rather than from
 * `pagination.page`, matching `NotificationsPagination`. The listing query keeps
 * the previous page on screen through `placeholderData` while the next one
 * loads, so `pagination` during that fetch is still the response for the page
 * the reader has already left — and reading the number out of it meant the pager
 * said "Page 1 of 3" after Next had been pressed. The requested page is the
 * honest answer to "where am I", and it is the value driving the query.
 *
 * `totalPages` and `total` still come from `pagination`: they describe the
 * collection rather than the reader's position, and the previous response is the
 * best available answer for both until the next one lands.
 */
export const ApplicationsPagination = ({
  page,
  pagination,
  isFetching,
  onPageChange
}: ApplicationsPaginationProps) => {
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
        Page {page} of {Math.max(totalPages, 1)} · {total} application{total === 1 ? "" : "s"}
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

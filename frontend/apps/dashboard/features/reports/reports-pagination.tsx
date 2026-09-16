"use client";

import { Button, tokens } from "@copilot/ui";
import type { ApiPagination } from "@copilot/types";

export interface ReportsPaginationProps {
  pagination: ApiPagination;
  isFetching: boolean;
  onPageChange: (page: number) => void;
}

/**
 * Renders from the `pagination` block the backend sends, which is why the list
 * call uses the client's `envelope` mode — unwrapping to `data` would leave
 * nothing to page with.
 */
export const ReportsPagination = ({ pagination, isFetching, onPageChange }: ReportsPaginationProps) => {
  const { page, totalPages, total } = pagination;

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
        Page {page} of {Math.max(totalPages, 1)} · {total} report{total === 1 ? "" : "s"}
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

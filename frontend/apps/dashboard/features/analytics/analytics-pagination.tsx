"use client";

import { Button, tokens } from "@copilot/ui";
import type { ApiPagination } from "@copilot/types";

export interface AnalyticsPaginationProps {
  pagination: ApiPagination;
  isFetching: boolean;
  onPageChange: (page: number) => void;
}

/**
 * Renders from the `pagination` block the company-wide listing sends, which is
 * why that call uses the client's `envelope` mode.
 *
 * The per-application listing has no equivalent: it returns a bare array with no
 * `total`, so it is capped with a limit selector instead of paged, and this
 * component is not used there.
 */
export const AnalyticsPagination = ({ pagination, isFetching, onPageChange }: AnalyticsPaginationProps) => {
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
        Page {page} of {Math.max(totalPages, 1)} · {total} snapshot{total === 1 ? "" : "s"}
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

"use client";

import { Table, tokens, type TableColumn } from "@copilot/ui";

/**
 * The body the three "recent" tiles share: a line saying how much of the
 * collection is on screen, then the rows themselves.
 *
 * The line is stated from the listing's own `pagination.total`, so it describes
 * the collection rather than the five rows above it - "5 of 3,214" is the part
 * of the sentence a count of rows could never supply.
 */
export interface TileListProps<TRow> {
  rows: TRow[];
  total: number;
  columns: Array<TableColumn<TRow>>;
  rowKey: (row: TRow) => string;
  emptyMessage: string;
  /** Plural noun for the summary line, e.g. "reports". */
  noun: string;
}

export const TileList = <TRow,>({ rows, total, columns, rowKey, emptyMessage, noun }: TileListProps<TRow>) => (
  <div style={{ display: "grid", gap: tokens.space(2) }}>
    {total > 0 ? (
      <p style={{ margin: 0, fontSize: tokens.font.size.sm, color: tokens.color.textMuted }}>
        Newest {rows.length} of {total.toLocaleString()} {noun}.
      </p>
    ) : null}

    <div style={{ overflowX: "auto" }}>
      <Table columns={columns} rows={rows} rowKey={rowKey} emptyMessage={emptyMessage} />
    </div>
  </div>
);

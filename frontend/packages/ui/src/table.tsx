import type { ReactNode } from "react";

import { tokens } from "./tokens";

export interface TableColumn<TRow> {
  key: string;
  header: ReactNode;
  render: (row: TRow) => ReactNode;
}

export interface TableProps<TRow> {
  columns: Array<TableColumn<TRow>>;
  rows: TRow[];
  rowKey: (row: TRow) => string;
  emptyMessage?: ReactNode;
}

/**
 * Presentational only: sorting, paging, selection and row interaction are a
 * feature concern and belong to whichever feature needs them. Server-safe.
 */
export const Table = <TRow,>({ columns, rows, rowKey, emptyMessage = "No data." }: TableProps<TRow>) => {
  if (rows.length === 0) {
    return (
      <p style={{ fontFamily: tokens.font.family, fontSize: tokens.font.size.md, color: tokens.color.textMuted }}>
        {emptyMessage}
      </p>
    );
  }

  return (
    <table
      style={{
        fontFamily: tokens.font.family,
        fontSize: tokens.font.size.md,
        color: tokens.color.text,
        width: "100%",
        borderCollapse: "collapse"
      }}
    >
      <thead>
        <tr>
          {columns.map((column) => (
            <th
              key={column.key}
              style={{
                textAlign: "left",
                padding: tokens.space(2),
                borderBottom: `1px solid ${tokens.color.border}`,
                color: tokens.color.textMuted,
                fontWeight: 600
              }}
            >
              {column.header}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={rowKey(row)}>
            {columns.map((column) => (
              <td key={column.key} style={{ padding: tokens.space(2), borderBottom: `1px solid ${tokens.color.border}` }}>
                {column.render(row)}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
};

"use client";

import { Badge, Button, Dialog, tokens } from "@copilot/ui";
import type { Analytics } from "@copilot/types";

import { useAnalyticsRecord } from "../../hooks/use-analytics";
import { AiSummaryPanel } from "./ai-summary-panel";
import { AnalyticsError } from "./analytics-states";
import { MetricBars } from "./metric-bars";

/**
 * One snapshot in full: its metrics as stat rows and bars, and the AI summary
 * the report pipeline wrote.
 *
 * The row that opened this is passed in and rendered immediately, so the panel
 * never opens empty — but `GET /api/analytics/:analyticsId` is still issued, and
 * its answer replaces the row when it arrives. That is not ceremony: report
 * generation reuses the existing document for a company/application/date rather
 * than writing a second one, so a re-run overwrites the very snapshot a list
 * page fetched minutes earlier.
 *
 * Built on the shared `Dialog`, as Milestone 43's create form is. It renders in
 * place rather than through a portal, so nothing here assumes a portal target.
 */

const labelStyle = {
  margin: 0,
  fontSize: tokens.font.size.sm,
  color: tokens.color.textMuted,
  textTransform: "uppercase" as const,
  letterSpacing: "0.04em"
};

export interface SnapshotDetailDrawerProps {
  /** The row that was clicked, or null when nothing is selected. */
  snapshot: Analytics | null;
  applicationName: (applicationId: string) => string;
  onClose: () => void;
}

export const SnapshotDetailDrawer = ({ snapshot, applicationName, onClose }: SnapshotDetailDrawerProps) => {
  const { data, error, isFetching } = useAnalyticsRecord(snapshot?.analyticsId ?? "");

  if (snapshot === null) {
    return null;
  }

  // The fetched record is authoritative; the row stands in until it lands. A
  // failed fetch is reported below rather than silently leaving the row on
  // screen as though it had been confirmed.
  const record = data ?? snapshot;

  return (
    <Dialog open title={`Analytics · ${record.date}`} onClose={onClose}>
      <div style={{ display: "grid", gap: tokens.space(4) }}>
        <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: tokens.space(3) }}>
          <Badge>{record.status}</Badge>
          <span style={{ fontSize: tokens.font.size.md, color: tokens.color.textMuted }}>
            {applicationName(record.applicationId)}
          </span>
          {isFetching ? (
            <span style={{ fontSize: tokens.font.size.sm, color: tokens.color.textMuted }}>Refreshing…</span>
          ) : null}
        </div>

        {error ? <AnalyticsError title="Could not load this snapshot" error={error} /> : null}

        <section style={{ display: "grid", gap: tokens.space(2) }}>
          <p style={labelStyle}>Metrics</p>
          <MetricBars metrics={record.metrics} />
        </section>

        <section style={{ display: "grid", gap: tokens.space(2) }}>
          <p style={labelStyle}>AI summary</p>
          <AiSummaryPanel summary={record.aiSummary} />
        </section>

        <p style={{ margin: 0, fontSize: tokens.font.size.sm, color: tokens.color.textMuted }}>
          Recorded {new Date(record.createdAt).toLocaleString()}
          {record.updatedAt !== record.createdAt ? ` · updated ${new Date(record.updatedAt).toLocaleString()}` : ""}
        </p>

        <div style={{ display: "flex", justifyContent: "flex-end" }}>
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>
    </Dialog>
  );
};

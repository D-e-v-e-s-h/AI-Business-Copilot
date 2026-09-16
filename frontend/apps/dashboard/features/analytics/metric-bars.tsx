"use client";

import { tokens } from "@copilot/ui";
import type { AnalyticsMetric } from "@copilot/types";

/**
 * A snapshot's metrics, as stat rows with a CSS-only comparison bar.
 *
 * Nothing here knows what a metric *is*. `metrics[]` is whatever each customer's
 * `sectionFieldMapping` produced — "sales" and "orders" are the canvas's
 * example, not a contract — so every row is rendered from the `label` and
 * `value` the backend sent, and an empty array is a legitimate state rather than
 * a failure.
 *
 * The bars are plain divs. No charting library is used anywhere in this
 * dashboard: the `ui` package names six components, the frontend architecture
 * names no charting dependency, and the Chart.js work belongs to the PDF report
 * pipeline in the backend.
 *
 * The scale is *within one snapshot*, and it is labelled as such, because a
 * snapshot's metrics have no common unit: revenue and an order count share an
 * axis only by accident. Negative values are drawn from their magnitude and kept
 * visibly signed in the number beside them.
 */

const formatValue = (value: number): string =>
  Number.isFinite(value) ? value.toLocaleString() : String(value);

export interface MetricBarsProps {
  metrics: AnalyticsMetric[];
  emptyMessage?: string;
}

export const MetricBars = ({ metrics, emptyMessage = "This snapshot recorded no metrics." }: MetricBarsProps) => {
  if (metrics.length === 0) {
    return (
      <p style={{ margin: 0, fontSize: tokens.font.size.md, color: tokens.color.textMuted }}>{emptyMessage}</p>
    );
  }

  const largest = metrics.reduce((max, metric) => Math.max(max, Math.abs(metric.value)), 0);

  return (
    <div style={{ display: "grid", gap: tokens.space(3) }}>
      {metrics.map((metric, index) => {
        // Every value being zero is a real answer, not a division to guess at.
        const width = largest === 0 ? 0 : (Math.abs(metric.value) / largest) * 100;

        return (
          // `key` is the customer's own mapped field name and is not
          // guaranteed unique within a snapshot, so the position disambiguates it.
          <div key={`${metric.key}-${index}`} style={{ display: "grid", gap: tokens.space(1) }}>
            <div
              style={{
                display: "flex",
                alignItems: "baseline",
                justifyContent: "space-between",
                gap: tokens.space(3),
                fontSize: tokens.font.size.md
              }}
            >
              {/* The label is the customer's own; the key is shown beside it
                  because two mapped fields can share a label. */}
              <span style={{ color: tokens.color.text }}>
                {metric.label}{" "}
                <span style={{ color: tokens.color.textMuted, fontSize: tokens.font.size.sm }}>({metric.key})</span>
              </span>
              <span style={{ fontWeight: 600, color: tokens.color.text }}>{formatValue(metric.value)}</span>
            </div>

            <div
              // Presentational only: the value is already stated above, so the
              // bar repeats it and is hidden from assistive technology.
              aria-hidden="true"
              style={{
                height: "8px",
                background: tokens.color.surface,
                border: `1px solid ${tokens.color.border}`,
                borderRadius: tokens.radius.sm,
                overflow: "hidden"
              }}
            >
              <div
                style={{
                  width: `${width}%`,
                  height: "100%",
                  background: metric.value < 0 ? tokens.color.danger : tokens.color.primary
                }}
              />
            </div>
          </div>
        );
      })}

      <p style={{ margin: 0, fontSize: tokens.font.size.sm, color: tokens.color.textMuted }}>
        Bars compare each metric against the largest value in this snapshot. Metrics may not share a unit.
      </p>
    </div>
  );
};

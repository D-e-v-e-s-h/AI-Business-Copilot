"use client";

import { tokens } from "@copilot/ui";
import type { Application } from "@copilot/types";

/**
 * Chooses which of the two analytics routes the section reads: "All
 * applications" is the paginated company-wide listing, and any single choice is
 * the per-application one.
 *
 * Presentational, and given its applications rather than fetching them: the
 * workspace above already lists them to resolve the ids in the table into names,
 * and fetching them twice would be two requests for one answer. It stays local
 * to this feature for the reason Milestone 46 gave for not reusing Chat's
 * selector — a component belonging to another feature is not a shared component.
 */
export interface AnalyticsApplicationSelectProps {
  value: string;
  applications: Application[];
  isPending: boolean;
  /** True when the application listing itself failed, e.g. a role without integration:view. */
  hasError: boolean;
  onChange: (applicationId: string) => void;
}

export const AnalyticsApplicationSelect = ({
  value,
  applications,
  isPending,
  hasError,
  onChange
}: AnalyticsApplicationSelectProps) => (
  <div style={{ display: "grid", gap: tokens.space(1) }}>
    <label
      style={{
        display: "flex",
        alignItems: "center",
        gap: tokens.space(2),
        fontFamily: tokens.font.family,
        fontSize: tokens.font.size.md,
        color: tokens.color.textMuted
      }}
    >
      Application
      <select
        value={value}
        disabled={isPending || hasError}
        onChange={(event) => {
          onChange(event.target.value);
        }}
        style={{
          fontFamily: tokens.font.family,
          fontSize: tokens.font.size.md,
          color: tokens.color.text,
          background: tokens.color.background,
          padding: `${tokens.space(1)} ${tokens.space(2)}`,
          border: `1px solid ${tokens.color.border}`,
          borderRadius: tokens.radius.sm,
          minWidth: "220px"
        }}
      >
        <option value="">All applications</option>
        {applications.map((application) => (
          <option key={application.integrationId} value={application.integrationId}>
            {application.applicationName}
          </option>
        ))}
      </select>
    </label>

    {hasError ? (
      <p style={{ margin: 0, fontSize: tokens.font.size.sm, color: tokens.color.textMuted }}>
        Applications could not be listed, so snapshots are shown by application id. The company-wide view still works.
      </p>
    ) : null}
  </div>
);

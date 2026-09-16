"use client";

import { tokens } from "@copilot/ui";

import { MAX_PAGE_SIZE, useApplications } from "../../hooks/use-applications";

export interface ReportApplicationSelectProps {
  label: string;
  value: string;
  /** The option shown for `""`. Omit it to require a choice. */
  allLabel?: string;
  onChange: (applicationId: string) => void;
}

/**
 * Reports are per application on both sides of this section: the listing takes
 * an optional `applicationId` filter, and a settings document belongs to exactly
 * one application.
 *
 * Reuses Milestone 43's `useApplications` — a shared hook — rather than Chat's
 * selector component, which belongs to another feature and offers no "all"
 * option. Every application is listed whatever its status: the backend decides
 * what it will serve, and hiding one would leave a user unable to see why theirs
 * is missing.
 */
export const ReportApplicationSelect = ({ label, value, allLabel, onChange }: ReportApplicationSelectProps) => {
  // The backend's maximum page size, so a company with more than a screenful of
  // applications can still pick any of them. A tenant past 100 would need a
  // searchable picker; the cap is the backend's own.
  const { data, isPending, error } = useApplications({ page: 1, limit: MAX_PAGE_SIZE });

  if (error) {
    return (
      <p style={{ margin: 0, color: tokens.color.danger, fontSize: tokens.font.size.md }}>
        Could not load applications.
      </p>
    );
  }

  const applications = data?.data ?? [];

  const placeholder =
    allLabel ??
    (isPending ? "Loading…" : applications.length === 0 ? "No applications registered" : "Select an application");

  return (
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
      {label}
      <select
        value={value}
        disabled={isPending || applications.length === 0}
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
        <option value="">{placeholder}</option>
        {applications.map((application) => (
          <option key={application.integrationId} value={application.integrationId}>
            {application.applicationName}
          </option>
        ))}
      </select>
    </label>
  );
};

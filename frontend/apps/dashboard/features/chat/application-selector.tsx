"use client";

import { tokens } from "@copilot/ui";

import { MAX_PAGE_SIZE, useApplications } from "../../hooks/use-applications";

export interface ApplicationSelectorProps {
  value: string;
  onChange: (applicationId: string) => void;
}

/**
 * Conversations are scoped per application — the backend requires
 * `applicationId` on the listing — so chat begins by choosing one.
 *
 * Reuses Milestone 43's `useApplications` rather than a second listing call.
 * Only ACTIVE and FAILED applications can actually serve a turn (tool execution
 * is gated on those two statuses), but every application is offered here: the
 * backend decides, and hiding one would leave a user unable to see why their
 * application is missing.
 */
export const ApplicationSelector = ({ value, onChange }: ApplicationSelectorProps) => {
  // The backend's maximum page size, so a company with more than a screenful of
  // applications can still pick any of them. A tenant past 100 would need a
  // paged or searchable picker; that is a bigger change than this milestone
  // needs, and the cap is the backend's own.
  const { data, isPending, error } = useApplications({ page: 1, limit: MAX_PAGE_SIZE });

  if (error) {
    return (
      <p style={{ margin: 0, color: tokens.color.danger, fontSize: tokens.font.size.md }}>
        Could not load applications.
      </p>
    );
  }

  const applications = data?.data ?? [];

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
      Application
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
        <option value="">
          {isPending ? "Loading…" : applications.length === 0 ? "No applications registered" : "Select an application"}
        </option>
        {applications.map((application) => (
          <option key={application.integrationId} value={application.integrationId}>
            {application.applicationName} ({application.status})
          </option>
        ))}
      </select>
    </label>
  );
};

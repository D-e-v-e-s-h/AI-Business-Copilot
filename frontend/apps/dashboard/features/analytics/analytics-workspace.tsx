"use client";

import { useState } from "react";
import { tokens } from "@copilot/ui";
import type { Analytics } from "@copilot/types";

import { MAX_PAGE_SIZE, useApplications } from "../../hooks/use-applications";
import { AllApplicationsAnalytics } from "./all-applications-analytics";
import { AnalyticsApplicationSelect } from "./analytics-application-select";
import { ApplicationAnalytics } from "./application-analytics";
import { SnapshotDetailDrawer } from "./snapshot-detail-drawer";

/**
 * The Analytics section: the pre-calculated snapshots the scheduled report
 * pipeline writes, read and never written here. The architecture defines no
 * create, update or delete route for them, and none is invented.
 *
 * The two modes are two different backend routes rather than one route with a
 * filter, because that is the shape the API has: the company-wide listing takes
 * only `page` and `limit`, and the per-application one takes a date range and a
 * cap and returns a bare array.
 *
 * The selected snapshot lives here rather than inside either mode, so the drawer
 * survives a page change or a filter change underneath it.
 */
export const AnalyticsWorkspace = () => {
  const [applicationId, setApplicationId] = useState("");
  const [selected, setSelected] = useState<Analytics | null>(null);

  // One listing serves both the selector and the table's id-to-name lookup.
  // The backend's maximum page size, so a company with more than a screenful of
  // applications can still pick any of them.
  const { data, isPending, error } = useApplications({ page: 1, limit: MAX_PAGE_SIZE });

  const applications = data?.data ?? [];
  const names = new Map(applications.map((application) => [application.integrationId, application.applicationName]));

  // An id the listing could not resolve — a deleted application, or a role
  // without integration:view — is shown as itself rather than as "Unknown".
  const applicationName = (id: string): string => names.get(id) ?? id;

  return (
    <div style={{ display: "grid", gap: tokens.space(5), fontFamily: tokens.font.family }}>
      <h1 style={{ margin: 0, fontSize: tokens.font.size.xl }}>Analytics</h1>

      <AnalyticsApplicationSelect
        value={applicationId}
        applications={applications}
        isPending={isPending}
        hasError={error !== null}
        onChange={(value) => {
          setApplicationId(value);
          // The drawer's subject belongs to the view that opened it.
          setSelected(null);
        }}
      />

      {applicationId === "" ? (
        <AllApplicationsAnalytics applicationName={applicationName} onSelect={setSelected} />
      ) : (
        <ApplicationAnalytics
          // Remounts per application, so one application's date range and cap
          // never carry over to the next.
          key={applicationId}
          applicationId={applicationId}
          applicationName={applicationName}
          onSelect={setSelected}
        />
      )}

      <SnapshotDetailDrawer
        snapshot={selected}
        applicationName={applicationName}
        onClose={() => {
          setSelected(null);
        }}
      />
    </div>
  );
};

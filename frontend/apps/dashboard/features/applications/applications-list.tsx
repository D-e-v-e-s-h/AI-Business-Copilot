"use client";

import Link from "next/link";
import { useState } from "react";
import { Button, Card, Table, tokens, type TableColumn } from "@copilot/ui";
import type { Application, IntegrationStatus } from "@copilot/types";
import { INTEGRATION_STATUSES } from "@copilot/types";

import { DEFAULT_PAGE_SIZE, useApplications } from "../../hooks/use-applications";
import { toErrorMessage } from "../../hooks/use-application-mutations";
import { ApplicationStatusBadge } from "./application-status-badge";
import { ApplicationsPagination } from "./applications-pagination";
import { CreateApplicationDialog } from "./create-application-dialog";

const ALL_STATUSES = "ALL" as const;

type StatusFilter = IntegrationStatus | typeof ALL_STATUSES;

const columns: Array<TableColumn<Application>> = [
  {
    key: "applicationName",
    header: "Application",
    render: (application) => (
      <Link
        href={`/applications/${encodeURIComponent(application.integrationId)}`}
        style={{ color: tokens.color.primary, textDecoration: "none", fontWeight: 600 }}
      >
        {application.applicationName}
      </Link>
    )
  },
  { key: "applicationType", header: "Type", render: (application) => application.applicationType },
  {
    key: "status",
    header: "Status",
    render: (application) => <ApplicationStatusBadge status={application.status} />
  },
  { key: "authenticationType", header: "Auth", render: (application) => application.authenticationType },
  {
    key: "allowedOrigins",
    header: "Browser origins",
    render: (application) =>
      application.allowedOrigins.length === 0 ? (
        <span style={{ color: tokens.color.textMuted }}>None</span>
      ) : (
        `${application.allowedOrigins.length}`
      )
  },
  {
    key: "lastSyncedAt",
    header: "Last synced",
    render: (application) =>
      application.lastSyncedAt === null ? (
        <span style={{ color: tokens.color.textMuted }}>Never</span>
      ) : (
        new Date(application.lastSyncedAt).toLocaleString()
      )
  }
];

export const ApplicationsList = () => {
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState<StatusFilter>(ALL_STATUSES);
  const [creating, setCreating] = useState(false);

  const query = {
    page,
    limit: DEFAULT_PAGE_SIZE,
    ...(status === ALL_STATUSES ? {} : { status })
  };

  const { data, error, isPending, isFetching } = useApplications(query);

  return (
    <div style={{ display: "grid", gap: tokens.space(4) }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: tokens.space(4) }}>
        <h1 style={{ margin: 0, fontFamily: tokens.font.family, fontSize: tokens.font.size.xl }}>Applications</h1>

        <div style={{ display: "flex", alignItems: "center", gap: tokens.space(3) }}>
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
            Status
            <select
              value={status}
              onChange={(event) => {
                setStatus(event.target.value as StatusFilter);
                // A filter change re-pages from the start; page 4 of "all" is
                // rarely page 4 of "FAILED", and an out-of-range page is empty.
                setPage(1);
              }}
              style={{
                fontFamily: tokens.font.family,
                fontSize: tokens.font.size.md,
                color: tokens.color.text,
                background: tokens.color.background,
                padding: `${tokens.space(1)} ${tokens.space(2)}`,
                border: `1px solid ${tokens.color.border}`,
                borderRadius: tokens.radius.sm
              }}
            >
              <option value={ALL_STATUSES}>All</option>
              {INTEGRATION_STATUSES.map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
          </label>

          <Button
            onClick={() => {
              setCreating(true);
            }}
          >
            New application
          </Button>
        </div>
      </div>

      {error ? (
        <Card title="Could not load applications" description={toErrorMessage(error)} />
      ) : isPending ? (
        <Card description="Loading applications…" />
      ) : (
        <Card>
          <div style={{ overflowX: "auto" }}>
            <Table
              columns={columns}
              rows={data.data}
              rowKey={(application) => application.integrationId}
              emptyMessage={
                status === ALL_STATUSES
                  ? "No applications registered yet."
                  : `No applications with status ${status}.`
              }
            />
          </div>

          <ApplicationsPagination
            page={page}
            pagination={data.pagination}
            isFetching={isFetching}
            onPageChange={setPage}
          />
        </Card>
      )}

      <CreateApplicationDialog
        open={creating}
        onClose={() => {
          setCreating(false);
        }}
      />
    </div>
  );
};

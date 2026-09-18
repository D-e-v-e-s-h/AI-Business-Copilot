"use client";

import { useState } from "react";
import { Button, Card, Table, tokens, type TableColumn } from "@copilot/ui";
import type { Report } from "@copilot/types";

import { MAX_PAGE_SIZE, useApplications } from "../../hooks/use-applications";
import { toErrorMessage } from "../../hooks/use-application-mutations";
import { useDownloadReport } from "../../hooks/use-report-mutations";
import { DEFAULT_REPORT_PAGE_SIZE, useReports } from "../../hooks/use-reports";
import { ReportApplicationSelect } from "./report-application-select";
import { ReportsPagination } from "./reports-pagination";

/**
 * Generated reports, which this dashboard reads and never creates: they are
 * produced by the scheduled BullMQ pipeline and removed by the 90-day retention
 * rule. There is deliberately no re-send and no regenerate — the backend defines
 * no route for either.
 */

const formatBytes = (bytes: number): string => {
  if (bytes < 1024) {
    return `${bytes} B`;
  }

  const kilobytes = bytes / 1024;

  return kilobytes < 1024 ? `${Math.round(kilobytes)} KB` : `${(kilobytes / 1024).toFixed(1)} MB`;
};

const dateInputStyle = {
  fontFamily: tokens.font.family,
  fontSize: tokens.font.size.md,
  color: tokens.color.text,
  background: tokens.color.background,
  padding: `${tokens.space(1)} ${tokens.space(2)}`,
  border: `1px solid ${tokens.color.border}`,
  borderRadius: tokens.radius.sm
} as const;

const filterLabelStyle = {
  display: "flex",
  alignItems: "center",
  gap: tokens.space(2),
  fontFamily: tokens.font.family,
  fontSize: tokens.font.size.md,
  color: tokens.color.textMuted
} as const;

export const ReportsList = () => {
  const [page, setPage] = useState(1);
  const [applicationId, setApplicationId] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");

  const downloadReport = useDownloadReport();

  // Reused rather than refetched: the selector above already lists every
  // application, and a report row carries only the id.
  const { data: applications } = useApplications({ page: 1, limit: MAX_PAGE_SIZE });

  const applicationNames = new Map(
    (applications?.data ?? []).map((application) => [application.integrationId, application.applicationName])
  );

  const query = {
    page,
    limit: DEFAULT_REPORT_PAGE_SIZE,
    // An empty filter is omitted entirely: the backend's list DTO is strict and
    // rejects `from=`, so "no filter" has to mean "no parameter".
    ...(applicationId === "" ? {} : { applicationId }),
    ...(from === "" ? {} : { from }),
    ...(to === "" ? {} : { to })
  };

  const { data, error, isPending, isFetching } = useReports(query);

  const columns: Array<TableColumn<Report>> = [
    { key: "reportDate", header: "Report date", render: (report) => report.reportDate },
    {
      key: "applicationId",
      header: "Application",
      render: (report) => applicationNames.get(report.applicationId) ?? report.applicationId
    },
    { key: "fileName", header: "File", render: (report) => report.fileName },
    { key: "fileSize", header: "Size", render: (report) => formatBytes(report.fileSize) },
    {
      key: "expiresAt",
      header: "Expires",
      render: (report) => new Date(report.expiresAt).toLocaleDateString()
    },
    {
      key: "download",
      header: "",
      render: (report) => (
        <Button
          variant="secondary"
          // Only the row being fetched is disabled: one mutation serves the
          // whole table, so its pending state has to be matched to its subject.
          disabled={downloadReport.isPending && downloadReport.variables?.reportId === report.reportId}
          onClick={() => {
            downloadReport.mutate(report);
          }}
        >
          {downloadReport.isPending && downloadReport.variables?.reportId === report.reportId
            ? "Downloading…"
            : "Download PDF"}
        </Button>
      )
    }
  ];

  const filtered = applicationId !== "" || from !== "" || to !== "";

  /** A filter change re-pages from the start; page 4 of one filter is rarely page 4 of another. */
  const applyFilter = (apply: () => void): void => {
    apply();
    setPage(1);
  };

  return (
    <div style={{ display: "grid", gap: tokens.space(4) }}>
      <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: tokens.space(3) }}>
        <ReportApplicationSelect
          label="Application"
          value={applicationId}
          allLabel="All applications"
          onChange={(value) => {
            applyFilter(() => {
              setApplicationId(value);
            });
          }}
        />

        <label style={filterLabelStyle}>
          From
          <input
            type="date"
            value={from}
            onChange={(event) => {
              applyFilter(() => {
                setFrom(event.target.value);
              });
            }}
            style={dateInputStyle}
          />
        </label>

        <label style={filterLabelStyle}>
          To
          <input
            type="date"
            value={to}
            onChange={(event) => {
              applyFilter(() => {
                setTo(event.target.value);
              });
            }}
            style={dateInputStyle}
          />
        </label>

        {filtered ? (
          <Button
            variant="secondary"
            onClick={() => {
              applyFilter(() => {
                setApplicationId("");
                setFrom("");
                setTo("");
              });
            }}
          >
            Clear filters
          </Button>
        ) : null}
      </div>

      {error ? (
        <Card title="Could not load reports" description={toErrorMessage(error)} />
      ) : isPending ? (
        <Card description="Loading reports…" />
      ) : (
        <Card>
          <div style={{ overflowX: "auto" }}>
            <Table
              columns={columns}
              rows={data.data}
              rowKey={(report) => report.reportId}
              emptyMessage={
                filtered
                  ? "No reports match these filters."
                  : "No reports have been generated yet. Reports are produced on the schedule configured below."
              }
            />
          </div>

          <ReportsPagination page={page} pagination={data.pagination} isFetching={isFetching} onPageChange={setPage} />
        </Card>
      )}
    </div>
  );
};

"use client";

import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import type { ApiPaginatedResponse, ListReportsQuery, Report } from "@copilot/types";

import { queryKeys } from "./query-keys";
import { useReportsApi } from "./use-reports-api";

/**
 * Feature hook for the generated-report listing - the step between the page and
 * TanStack Query on the canvas's dashboard data-flow diagram.
 *
 * Reports are produced by the scheduled pipeline rather than by anything the
 * dashboard does, so there is no mutation to invalidate this list: it changes
 * when a job runs, and a refetch is the only way to see that.
 */

export const DEFAULT_REPORT_PAGE_SIZE = 20;

export const useReports = (query: ListReportsQuery): UseQueryResult<ApiPaginatedResponse<Report>> => {
  const api = useReportsApi();

  return useQuery({
    queryKey: queryKeys.reports.list(query),
    queryFn: async () => api.list(query),
    // Keeps the previous page on screen while the next one loads, so paging does
    // not blank the table and jump the scroll position.
    placeholderData: (previous) => previous
  });
};

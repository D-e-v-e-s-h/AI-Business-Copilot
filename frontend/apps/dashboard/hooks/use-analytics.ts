"use client";

import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import type {
  Analytics,
  ApiPaginatedResponse,
  ListAnalyticsForApplicationQuery,
  ListAnalyticsQuery
} from "@copilot/types";

import { queryKeys } from "./query-keys";
import { useAnalyticsApi } from "./use-analytics-api";

/**
 * Feature hooks for the Analytics section - the step between the page and
 * TanStack Query on the canvas's dashboard data-flow diagram.
 *
 * All three are reads, and there is no mutation anywhere in this section to
 * invalidate them: analytics documents are written by the scheduled report
 * pipeline, so a snapshot appears when a job runs and a refetch is the only way
 * to see it.
 */

export const DEFAULT_ANALYTICS_PAGE_SIZE = 20;

/** The backend's cap on both listings' `limit`. */
export const MAX_ANALYTICS_LIMIT = 100;

/** The `limit` values the per-application view offers. All are within the cap. */
export const APPLICATION_ANALYTICS_LIMITS = [7, 14, 30, 60, 100] as const;

export const DEFAULT_APPLICATION_ANALYTICS_LIMIT = 30;

/** Company-wide, every application, paginated. This route takes no filters. */
export const useAnalytics = (query: ListAnalyticsQuery): UseQueryResult<ApiPaginatedResponse<Analytics>> => {
  const api = useAnalyticsApi();

  return useQuery({
    queryKey: queryKeys.analytics.list(query),
    queryFn: async () => api.list(query),
    // Keeps the previous page on screen while the next one loads, so paging does
    // not blank the table and jump the scroll position.
    placeholderData: (previous) => previous
  });
};

/**
 * One application's snapshots, newest first. Returns a bare array: this route
 * sends no `pagination` block, so there is nothing to page with.
 */
export const useApplicationAnalytics = (
  applicationId: string,
  query: ListAnalyticsForApplicationQuery
): UseQueryResult<Analytics[]> => {
  const api = useAnalyticsApi();

  return useQuery({
    queryKey: queryKeys.analytics.application(applicationId, query),
    queryFn: async () => api.listForApplication(applicationId, query),
    enabled: applicationId !== "",
    placeholderData: (previous) => previous
  });
};

/**
 * One snapshot by id, backing the detail drawer.
 *
 * The listing row already carries the whole document, so this is not the only
 * way to see one - but it is the authoritative copy. Report generation reuses
 * the existing document for a company/application/date rather than creating a
 * second one, so a re-run overwrites the very snapshot a stale list page is
 * still showing.
 */
export const useAnalyticsRecord = (analyticsId: string): UseQueryResult<Analytics> => {
  const api = useAnalyticsApi();

  return useQuery({
    queryKey: queryKeys.analytics.detail(analyticsId),
    queryFn: async () => api.get(analyticsId),
    enabled: analyticsId !== ""
  });
};

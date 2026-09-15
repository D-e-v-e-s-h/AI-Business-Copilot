"use client";

import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import type { ApiPaginatedResponse, Application, ListApplicationsQuery } from "@copilot/types";

import { queryKeys } from "./query-keys";
import { useIntegrationsApi } from "./use-integrations-api";

/**
 * Feature hook — the step between a page and TanStack Query on the canvas's
 * dashboard data-flow diagram:
 *
 *   Page / Client Component -> Feature Hook -> TanStack Query
 *     -> Shared API Client -> HTTP REST -> Backend API
 *
 * The page never touches the API module or a query key; it asks for
 * applications and gets them.
 */

export const DEFAULT_PAGE_SIZE = 20;

/**
 * The largest page the backend's list query accepts (`limit` is capped at 100).
 * Used where a caller needs the whole set rather than a page of it — a picker,
 * say — instead of silently showing only the first twenty.
 */
export const MAX_PAGE_SIZE = 100;

export const useApplications = (query: ListApplicationsQuery): UseQueryResult<ApiPaginatedResponse<Application>> => {
  const api = useIntegrationsApi();

  return useQuery({
    queryKey: queryKeys.applications.list(query),
    queryFn: async () => api.list(query),
    // Keeps the previous page on screen while the next one loads, so paging
    // does not blank the table and jump the scroll position.
    placeholderData: (previous) => previous
  });
};

export const useApplication = (integrationId: string): UseQueryResult<Application> => {
  const api = useIntegrationsApi();

  return useQuery({
    queryKey: queryKeys.applications.detail(integrationId),
    queryFn: async () => api.get(integrationId),
    enabled: integrationId !== ""
  });
};

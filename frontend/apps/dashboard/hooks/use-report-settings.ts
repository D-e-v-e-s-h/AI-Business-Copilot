"use client";

import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import { ApiError } from "@copilot/api-client";
import type { ReportSettings } from "@copilot/types";

import { queryKeys } from "./query-keys";
import { useReportSettingsApi } from "./use-reports-api";

/**
 * One application's report settings, or `null` when it has none.
 *
 * The 404 is translated here rather than left to the caller, because for this
 * route it is not a failure: "this application has never been configured" is the
 * starting state of every application, and the UI answers it with a create form.
 * Every other status still throws, so a 403 or a 500 is not quietly rendered as
 * "not configured yet".
 */
const isNotFound = (error: unknown): boolean => error instanceof ApiError && error.status === 404;

export const useReportSettings = (applicationId: string): UseQueryResult<ReportSettings | null> => {
  const api = useReportSettingsApi();

  return useQuery({
    queryKey: queryKeys.reportSettings.detail(applicationId),
    queryFn: async () => {
      try {
        return await api.get(applicationId);
      } catch (error) {
        if (isNotFound(error)) {
          return null;
        }

        throw error;
      }
    },
    enabled: applicationId !== "",
    // A 404 is a resolved value here, so the only errors left are ones a retry
    // will not fix any faster than the user pressing the button again.
    retry: false
  });
};

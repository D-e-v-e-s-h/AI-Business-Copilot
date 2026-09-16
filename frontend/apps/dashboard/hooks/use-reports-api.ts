"use client";

import { useMemo } from "react";
import {
  createReportSettingsApi,
  createReportsApi,
  type ReportSettingsApi,
  type ReportsApi
} from "@copilot/api-client";

import { createDashboardApiClient } from "../lib/api-client";
import { useTokenProvider } from "../providers/token-provider";

/**
 * Same shape as `useIntegrationsApi` and `useChatApi`: memoised on the token
 * provider, so the client is not rebuilt on every keystroke in a form, while the
 * provider itself is still called fresh on each request.
 *
 * Two modules rather than one because the backend has two resources here -
 * `/api/reports` is read-only output, `/api/report-settings` is the
 * configuration that produces it - and only the settings half is ever written.
 */
export const useReportsApi = (): ReportsApi => {
  const tokenProvider = useTokenProvider();

  return useMemo(() => createReportsApi(createDashboardApiClient(tokenProvider)), [tokenProvider]);
};

export const useReportSettingsApi = (): ReportSettingsApi => {
  const tokenProvider = useTokenProvider();

  return useMemo(() => createReportSettingsApi(createDashboardApiClient(tokenProvider)), [tokenProvider]);
};

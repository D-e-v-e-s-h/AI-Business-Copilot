"use client";

import { useMemo } from "react";
import { createAnalyticsApi, type AnalyticsApi } from "@copilot/api-client";

import { createDashboardApiClient } from "../lib/api-client";
import { useTokenProvider } from "../providers/token-provider";

/**
 * Same shape as `useIntegrationsApi`, `useChatApi` and `useReportsApi`:
 * memoised on the token provider, so the client is not rebuilt on every
 * keystroke in a filter, while the provider itself is still called fresh on
 * each request.
 */
export const useAnalyticsApi = (): AnalyticsApi => {
  const tokenProvider = useTokenProvider();

  return useMemo(() => createAnalyticsApi(createDashboardApiClient(tokenProvider)), [tokenProvider]);
};

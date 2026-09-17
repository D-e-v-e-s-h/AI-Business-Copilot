"use client";

import { useMemo } from "react";
import { createActivityLogsApi, type ActivityLogsApi } from "@copilot/api-client";

import { createDashboardApiClient } from "../lib/api-client";
import { useTokenProvider } from "../providers/token-provider";

/**
 * Same shape as every other feature's API hook: memoised on the token provider,
 * so the client is not rebuilt on every filter change or page change, while the
 * provider itself is still called fresh on each request.
 */
export const useActivityLogsApi = (): ActivityLogsApi => {
  const tokenProvider = useTokenProvider();

  return useMemo(() => createActivityLogsApi(createDashboardApiClient(tokenProvider)), [tokenProvider]);
};

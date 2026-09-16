"use client";

import { useMemo } from "react";
import { createAccessControlApi, type AccessControlApi } from "@copilot/api-client";

import { createDashboardApiClient } from "../lib/api-client";
import { useTokenProvider } from "../providers/token-provider";

/**
 * Same shape as every other feature's API hook: memoised on the token provider,
 * so the client is not rebuilt on every keystroke in a form or every checkbox
 * toggle in the permission matrix, while the provider itself is still called
 * fresh on each request.
 *
 * One module for both halves of the section — roles and permissions share a
 * mount, a router and a `:roleId`, and the backend exposes them as one resource.
 */
export const useAccessControlApi = (): AccessControlApi => {
  const tokenProvider = useTokenProvider();

  return useMemo(() => createAccessControlApi(createDashboardApiClient(tokenProvider)), [tokenProvider]);
};

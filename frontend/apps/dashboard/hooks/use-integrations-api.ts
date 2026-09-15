"use client";

import { useMemo } from "react";
import { createIntegrationsApi, type IntegrationsApi } from "@copilot/api-client";

import { createDashboardApiClient } from "../lib/api-client";
import { useTokenProvider } from "../providers/token-provider";

/**
 * Builds the Applications feature's API module around whatever token provider
 * the host has supplied.
 *
 * Memoised on the provider rather than created per render, so the client is not
 * rebuilt on every keystroke in a form. The provider itself is called fresh on
 * each request, so a host that rotates its token needs no cooperation here.
 */
export const useIntegrationsApi = (): IntegrationsApi => {
  const tokenProvider = useTokenProvider();

  return useMemo(() => createIntegrationsApi(createDashboardApiClient(tokenProvider)), [tokenProvider]);
};

"use client";

import { useMemo } from "react";
import { createChatApi, type ChatApi } from "@copilot/api-client";

import { createDashboardApiClient } from "../lib/api-client";
import { useTokenProvider } from "../providers/token-provider";

/** Same shape as `useIntegrationsApi`: one client, memoised on the token provider. */
export const useChatApi = (): ChatApi => {
  const tokenProvider = useTokenProvider();

  return useMemo(() => createChatApi(createDashboardApiClient(tokenProvider)), [tokenProvider]);
};

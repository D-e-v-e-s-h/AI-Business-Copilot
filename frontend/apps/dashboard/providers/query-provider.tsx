"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { ApiError } from "@copilot/api-client";

/**
 * TanStack Query sits between the feature hooks and the shared API client on
 * the canvas's dashboard data-flow diagram. This milestone installs it; no
 * query or mutation exists yet.
 *
 * The client is created inside `useState` rather than at module scope so that
 * one server process never shares a cache across users.
 */

const shouldRetry = (failureCount: number, error: unknown): boolean => {
  // A 401/403/404/409 will not become a different answer by being asked again,
  // and retrying a 429 makes the rate limit that produced it worse.
  if (error instanceof ApiError && error.status !== null && error.status < 500) {
    return false;
  }

  return failureCount < 2;
};

export const QueryProvider = ({ children }: { children: ReactNode }) => {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            retry: shouldRetry,
            refetchOnWindowFocus: false,
            staleTime: 30_000
          },
          mutations: {
            retry: false
          }
        }
      })
  );

  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
};

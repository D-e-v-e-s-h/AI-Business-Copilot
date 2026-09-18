import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, type RenderOptions, type RenderResult } from "@testing-library/react";
import { vi } from "vitest";
import type { ReactElement, ReactNode } from "react";
import type { TokenProvider } from "@copilot/api-client";

import { ToastRegion } from "../components/toast-region";
import { ToastProvider } from "../providers/toast-provider";
import { TokenProviderProvider } from "../providers/token-provider";
import type { ApiStub } from "./api-stub";

/**
 * The provider tree a feature component needs, minus the app shell.
 *
 * It mirrors `AppProviders` - token provider, query client, toasts - with two
 * deliberate differences.
 *
 * **The token provider is always passed explicitly.** `TokenProviderProvider`
 * falls back to `devTokenProvider` and then to `unconfiguredTokenProvider`, and
 * neither belongs in a test: the first reads an environment variable a
 * developer may or may not have set, so the suite would pass or fail by
 * machine, and the second throws before any request is made. A fixed string
 * keeps the `Authorization` header real and the test hermetic.
 *
 * **Retries are off.** The shipped client retries a 5xx twice, which is correct
 * in the app and only slows a test down; nothing in this suite asserts retry
 * behaviour, and the errors it does assert on - 403, 404, 409 - are never
 * retried in production either.
 *
 * **`ToastRegion` is mounted**, as `app/(dashboard)/layout.tsx` mounts it.
 * `ToastProvider` only holds the queue; without the region nothing renders it,
 * and the mutation hooks' entire failure vocabulary - the backend's message and
 * the request id it logged the failure under - would be unobservable. It is the
 * one piece of the app shell this tree includes, because it is the only one a
 * feature component talks to.
 */

export const TEST_TOKEN = "test-jwt-token";

const testTokenProvider: TokenProvider = () => TEST_TOKEN;

export const createTestQueryClient = (): QueryClient =>
  new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        refetchOnWindowFocus: false,
        // The app's 30-second staleness window would stop a deliberate refetch
        // inside a test from ever reaching the stub.
        staleTime: 0
      },
      mutations: { retry: false }
    }
  });

export interface RenderWithProvidersOptions extends Omit<RenderOptions, "wrapper"> {
  /** Installed as `globalThis.fetch` before the first render. */
  stub?: ApiStub;
  queryClient?: QueryClient;
}

export interface RenderWithProvidersResult extends RenderResult {
  queryClient: QueryClient;
}

export const renderWithProviders = (
  ui: ReactElement,
  { stub, queryClient = createTestQueryClient(), ...options }: RenderWithProvidersOptions = {}
): RenderWithProvidersResult => {
  if (stub !== undefined) {
    vi.stubGlobal("fetch", stub.fetch);
  }

  const Wrapper = ({ children }: { children: ReactNode }) => (
    <TokenProviderProvider tokenProvider={testTokenProvider}>
      <QueryClientProvider client={queryClient}>
        <ToastProvider>
          {children}
          <ToastRegion />
        </ToastProvider>
      </QueryClientProvider>
    </TokenProviderProvider>
  );

  return { ...render(ui, { wrapper: Wrapper, ...options }), queryClient };
};

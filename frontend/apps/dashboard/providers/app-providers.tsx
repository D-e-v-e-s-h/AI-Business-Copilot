"use client";

import type { ReactNode } from "react";

import { QueryProvider } from "./query-provider";
import { ToastProvider } from "./toast-provider";
import { TokenProviderProvider } from "./token-provider";

/**
 * The one client boundary at the root of the tree. Everything below it can be a
 * Server Component again; only components that actually need state, handlers or
 * browser APIs mark themselves "use client".
 */
export const AppProviders = ({ children }: { children: ReactNode }) => (
  <TokenProviderProvider>
    <QueryProvider>
      <ToastProvider>{children}</ToastProvider>
    </QueryProvider>
  </TokenProviderProvider>
);

"use client";

import { createContext, useContext, useMemo, type ReactNode } from "react";
import { unconfiguredTokenProvider, type TokenProvider } from "@copilot/api-client";

import { devTokenProvider } from "../lib/dev-token";

/**
 * AUTHENTICATION MODEL (Architecture_Design.excalidraw):
 *
 *   The Copilot does not provide login or signup. Authentication is owned by
 *   the customer's main application. The Copilot receives an externally issued
 *   JWT, validates it, and applies RBAC.
 *
 * This provider is the dashboard's entire authentication surface: a slot for a
 * token-producing function that something outside this app supplies. There is
 * no login route, no credential form, no password handling, no token storage
 * and no refresh flow here, and none may be added - a Copilot-owned login would
 * contradict the frozen model.
 *
 * Left unconfigured, `unconfiguredTokenProvider` throws on the first request
 * with a message naming the cause, which is the correct outcome: the wiring is
 * proven present without a token being invented to fill it.
 *
 * Milestone 42 adds exactly one fallback, and only for local work: a
 * development token read from the environment (see `lib/dev-token.ts`). It is
 * inert in a production build and inert when the variable is unset, so the
 * unconfigured behaviour above remains the default everywhere that matters.
 * Production token transport stays deferred until the main-application contract
 * is defined.
 */

const TokenProviderContext = createContext<TokenProvider>(unconfiguredTokenProvider);

export interface TokenProviderProviderProps {
  tokenProvider?: TokenProvider;
  children: ReactNode;
}

export const TokenProviderProvider = ({ tokenProvider, children }: TokenProviderProviderProps) => {
  // Precedence is explicit: a provider passed by the host always wins, the
  // development fixture only fills a gap, and the refusing provider is the
  // floor. A production build reaches the floor because `devTokenProvider` is
  // null there.
  const value = useMemo<TokenProvider>(
    () => tokenProvider ?? devTokenProvider ?? unconfiguredTokenProvider,
    [tokenProvider]
  );

  return <TokenProviderContext.Provider value={value}>{children}</TokenProviderContext.Provider>;
};

export const useTokenProvider = (): TokenProvider => useContext(TokenProviderContext);

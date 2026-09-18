import "@testing-library/jest-dom/vitest";

import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

/**
 * Per-test setup for the shared UI suite.
 *
 * Deliberately thin. These components take props and render markup — they make
 * no requests, read no environment and own no global state — so there is no
 * `fetch` floor to install and nothing to reset beyond unmounting. The suite
 * asserts semantics, not styling: everything here is inline-styled from
 * `tokens.ts` and jsdom has no cascade worth querying.
 *
 * `cleanup` is explicit because `globals: false` means Testing Library's own
 * auto-cleanup, which hooks a global `afterEach`, never registers.
 */
afterEach(() => {
  cleanup();
});

import "@testing-library/jest-dom/vitest";

import { cleanup } from "@testing-library/react";
import { afterEach, beforeEach, vi } from "vitest";

/**
 * Per-test setup.
 *
 * The important line is the fetch floor. Every test in this app renders
 * components that reach the shared API client, and the client reaches
 * `globalThis.fetch`. Left alone that is a real network call to
 * `http://localhost:5000` - which succeeds on a developer's machine with the
 * backend running, fails in CI, and in both cases tests something other than
 * this dashboard. So the default implementation throws, naming the request that
 * was not stubbed, and a test that wants a response installs one explicitly
 * through `createApiStub`.
 */
beforeEach(() => {
  vi.stubGlobal("fetch", (input: RequestInfo | URL) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const message = `Unstubbed network call to ${url}. Install a stub with createApiStub() from test/api-stub.ts; the dashboard suite never reaches a real backend.`;

    // Reported as well as rejected: the API client turns any `fetch` rejection
    // into `CLIENT_NETWORK_ERROR`, so without this the cause is invisible and
    // the test fails looking like a backend outage.
    console.error(message);

    return Promise.reject(new Error(message));
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

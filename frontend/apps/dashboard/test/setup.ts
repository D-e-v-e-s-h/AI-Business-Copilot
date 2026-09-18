import "@testing-library/jest-dom/vitest";

import { configure } from "@testing-library/dom";
import { cleanup } from "@testing-library/react";
import { afterEach, beforeEach, vi } from "vitest";

/**
 * Testing Library's own async budget, which is separate from Vitest's
 * `testTimeout` and much shorter: `findBy*` and `waitFor` give up after one
 * second by default, whatever the test timeout says.
 *
 * One second is not enough for the transcript, which resolves its page in two
 * round trips - page 1 to learn how many pages exist, then the last page - with
 * a re-render between them. Under twenty test files competing for cores that
 * exceeds a second while nothing is actually wrong. Five seconds still fails a
 * query that will never match, well inside the 20-second test timeout.
 */
configure({ asyncUtilTimeout: 5_000 });

/**
 * The object URLs handed out during one test, newest last.
 *
 * jsdom implements neither `URL.createObjectURL` nor `URL.revokeObjectURL` -
 * both are `undefined` on jsdom 30 - and the report download in
 * `use-report-mutations` calls both. Without a shim the download throws
 * `URL.createObjectURL is not a function`, which a test would read as a failed
 * download rather than as a missing browser API.
 *
 * The shim is a real registry rather than a bare `vi.fn()`, so a test can assert
 * the thing that actually matters: that the bytes handed to the anchor are the
 * bytes the API returned, and that the URL is revoked afterwards rather than
 * leaked. `revoked` is kept rather than deleted, because "was created and then
 * revoked" and "was never created" are different outcomes and a Map that forgets
 * cannot tell them apart.
 */
export interface ObjectUrlEntry {
  url: string;
  blob: Blob;
  revoked: boolean;
}

export const objectUrls: ObjectUrlEntry[] = [];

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

  objectUrls.length = 0;

  // A *subclass*, not a replacement object. `URL` is a constructor the API
  // client and `test/api-stub.ts` both call - `new URL(href)` is how every
  // request is parsed - so swapping in a plain object carrying two functions
  // would break parsing in every test to fix downloading in one. Extending keeps
  // construction, `instanceof` and the inherited statics (`canParse`, `parse`)
  // exactly as they were and adds only the two methods jsdom is missing.
  //
  // `vi.stubGlobal` rather than assignment, so `vi.unstubAllGlobals()` below
  // restores jsdom's own `URL` - with both methods undefined again - and no test
  // can come to depend on a shim another test installed.
  class TestURL extends URL {
    static override createObjectURL(blob: Blob): string {
      const entry: ObjectUrlEntry = { url: `blob:dashboard-test/${objectUrls.length + 1}`, blob, revoked: false };

      objectUrls.push(entry);

      return entry.url;
    }

    static override revokeObjectURL(url: string): void {
      const entry = objectUrls.find((candidate) => candidate.url === url);

      if (entry !== undefined) {
        entry.revoked = true;
      }
    }
  }

  vi.stubGlobal("URL", TestURL);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

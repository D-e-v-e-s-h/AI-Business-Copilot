import { expect } from "@playwright/test";

import { STUB_BASE_URL } from "../stub/config";
import type { RecordedRequest } from "../stub/server";

/**
 * The stub's read-only control surface.
 *
 * The stub runs in the Playwright *main* process and the specs run in worker
 * processes, so its request log is reached over HTTP rather than by importing a
 * module. Nothing here changes how the API routes answer — they are stateless by
 * design; this only reads what they were asked.
 */

export const clearStubRequests = async (): Promise<void> => {
  const response = await fetch(`${STUB_BASE_URL}/__stub/requests`, { method: "DELETE" });

  if (!response.ok) {
    throw new Error(`Could not reset the stub request log: HTTP ${String(response.status)}`);
  }
};

export const stubRequests = async (): Promise<RecordedRequest[]> => {
  const response = await fetch(`${STUB_BASE_URL}/__stub/requests`);

  if (!response.ok) {
    throw new Error(`Could not read the stub request log: HTTP ${String(response.status)}`);
  }

  return (await response.json()) as RecordedRequest[];
};

/** Every request the stub saw for one path, in order. */
export const requestsTo = async (pathname: string): Promise<RecordedRequest[]> =>
  (await stubRequests()).filter((request) => request.pathname === pathname);

/**
 * **The loud half of "unknown stub routes must fail loudly."**
 *
 * The stub writes an unmatched path to stderr and answers a `NOT_FOUND`
 * envelope; on its own that is indistinguishable, from inside the browser, from
 * a backend that legitimately answers 404 — and a page that renders an empty
 * state for it would look perfectly healthy. So every test additionally asserts
 * that nothing reached a route nobody stubbed, which turns a silent hole in the
 * route table into a named failure in the test that caused it.
 */
export const expectNoUnexpectedRequests = async (): Promise<void> => {
  const unexpected = (await stubRequests()).filter((request) => !request.matched);

  expect(
    unexpected.map((request) => `${request.method} ${request.pathname}`),
    "the page reached routes the E2E stub does not implement — add them deliberately, or fix the caller"
  ).toEqual([]);
};

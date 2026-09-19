"use client";

import { RouteError } from "../../components/route-error";

/**
 * The route-group error boundary (Milestone 58).
 *
 * Placed on the `(dashboard)` group rather than on each of the nine sections: the
 * failure mode and the recovery are identical for all of them, and one file here
 * wraps every `page.tsx` in the group. It wraps `loading.js`, `not-found.js`,
 * `page.js` and any nested `layout.js` below it — but **not** the group's own
 * `layout.tsx`, which is what `app/global-error.tsx` is for.
 *
 * Because the group layout survives, a crashed section keeps the sidebar, the
 * header and the toast region: the operator can navigate away instead of being
 * left on a dead page. That is the same reasoning as the widget's inner boundary
 * around `ChatPanel`.
 *
 * Thin by design. Everything worth testing is in `RouteError`, which the Vitest
 * suite can mount directly; Next's wiring of this file to the segment can only
 * be exercised in a real browser.
 */
const DashboardRouteError = ({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) => (
  <RouteError error={error} retry={retry} />
);

export default DashboardRouteError;

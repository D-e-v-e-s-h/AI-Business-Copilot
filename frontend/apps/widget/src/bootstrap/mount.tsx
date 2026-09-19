import { StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createApiClient, createChatApi } from "@copilot/api-client";

import { reportToHost } from "../chat/report-to-host";
import { WidgetErrorBoundary } from "../components/widget-error-boundary";
import { WidgetRoot } from "../components/widget-root";
import type { ResolvedWidgetConfig, WidgetInstance } from "../types";
import { createWidgetHost } from "./create-host";

/**
 * Mount React Application -> Chat Widget UI (Architecture_Design.excalidraw).
 *
 * The API client is built here, once per widget instance, and given the host's
 * `tokenProvider` - so every request the widget makes carries the customer's
 * own JWT, fetched fresh at call time.
 *
 * `createChatApi` is the shared feature module the dashboard already uses. The
 * widget calls exactly one of its eight methods; the rest are unreachable from
 * a customer origin under the current CORS policy, and none is re-declared here.
 *
 * RENDER-ERROR CONTAINMENT (Milestone 58). Two things happen below, and they do
 * different jobs — neither replaces the other.
 *
 * The **error boundary** decides what the user sees. Without one React unmounts
 * the entire root on a render error, so the widget would vanish and leave the
 * host element behind as an empty shell.
 *
 * The **root callbacks** decide what escapes. React's defaults are to
 * `reportError` an uncaught error — which surfaces in the customer's page as an
 * uncaught error they did not cause — and to `console.error` a caught or
 * recoverable one, in a console the widget has no business writing to. Supplying
 * all three *replaces* those defaults, which is what keeps `console.*` absent
 * from `apps/widget/src` and keeps the failure inside the widget. They are also
 * the single reporting path: the boundary deliberately reports nothing, so one
 * failure produces one call to the host.
 */
export const mountWidget = (config: ResolvedWidgetConfig): WidgetInstance => {
  const host = createWidgetHost();

  const apiClient = createApiClient({
    baseUrl: config.apiBaseUrl,
    tokenProvider: config.tokenProvider
  });

  const chatApi = createChatApi(apiClient);

  /**
   * `errorInfo` is discarded on all three. React offers a `componentStack`, but
   * `WidgetConfig.onError` is `(error: unknown) => void` and widening a public
   * contract is an architecture change, not an implementation detail. A host
   * that wants a stack reads `error.stack`; a host that wants the component path
   * does not get it, and that is a stated limitation rather than an oversight.
   *
   * No de-duplication. `reportToHost` is stateless, and under `StrictMode` React
   * re-runs a failing render in development, so a development build may report
   * the same failure more than once. Remembering what was already reported would
   * mean holding error identities for the life of the widget in a customer's
   * page, to solve a development-only cosmetic — and it would risk swallowing a
   * genuine second occurrence in production, which is the case that matters.
   */
  const report = (error: unknown): void => {
    reportToHost(config.onError, error);
  };

  const root: Root = createRoot(host.mountPoint, {
    // A render error a boundary caught. The user already has the fallback; this
    // is the host's copy.
    onCaughtError: report,
    // Nothing caught it — a crash in `WidgetRoot` itself, or in the outer
    // boundary. React tears the root down either way; this stops it also
    // rethrowing into the customer's application.
    onUncaughtError: report,
    // Hydration and concurrent-render recoveries. The widget never hydrates, so
    // this should not fire; it is wired anyway because its default is another
    // `console.error` in somebody else's page.
    onRecoverableError: report
  });

  root.render(
    <StrictMode>
      {/*
        * The outer boundary renders **nothing**. If the widget as a whole is
        * broken there is no panel to put a message in, and an error box hovering
        * over a page whose owner did not ask for one is worse than the widget
        * quietly not being there. The host still learns, through `onError`
        * above, and can decide what its own page should say.
        */}
      <WidgetErrorBoundary fallback={null}>
        <WidgetRoot config={config} chatApi={chatApi} />
      </WidgetErrorBoundary>
    </StrictMode>
  );

  return {
    destroy: () => {
      // Unmount before removing the host: React cleans up its listeners while
      // the nodes it owns still exist.
      root.unmount();
      host.remove();
    }
  };
};

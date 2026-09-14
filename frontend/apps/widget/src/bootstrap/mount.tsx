import { StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createApiClient } from "@copilot/api-client";

import { WidgetRoot } from "../components/widget-root";
import type { ResolvedWidgetConfig, WidgetInstance } from "../types";
import { createWidgetHost } from "./create-host";

/**
 * Mount React Application -> Chat Widget UI (Architecture_Design.excalidraw).
 *
 * The API client is built here, once per widget instance, and given the host's
 * `tokenProvider` - so every request the widget makes carries the customer's
 * own JWT, fetched fresh at call time.
 */
export const mountWidget = (config: ResolvedWidgetConfig): WidgetInstance => {
  const host = createWidgetHost();

  const apiClient = createApiClient({
    baseUrl: config.apiBaseUrl,
    tokenProvider: config.tokenProvider
  });

  const root: Root = createRoot(host.mountPoint);

  root.render(
    <StrictMode>
      <WidgetRoot config={config} apiClient={apiClient} />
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

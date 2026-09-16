import { StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createApiClient, createChatApi } from "@copilot/api-client";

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
 */
export const mountWidget = (config: ResolvedWidgetConfig): WidgetInstance => {
  const host = createWidgetHost();

  const apiClient = createApiClient({
    baseUrl: config.apiBaseUrl,
    tokenProvider: config.tokenProvider
  });

  const chatApi = createChatApi(apiClient);

  const root: Root = createRoot(host.mountPoint);

  root.render(
    <StrictMode>
      <WidgetRoot config={config} chatApi={chatApi} />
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

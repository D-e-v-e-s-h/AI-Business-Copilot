import type { TokenProvider } from "@copilot/api-client";

import {
  DEFAULT_API_BASE_URL,
  DEFAULT_LOCALE,
  DEFAULT_POSITION,
  DEFAULT_PRIMARY_COLOR,
  type ResolvedWidgetConfig,
  type WidgetConfig
} from "../types";

/**
 * Validates the host's config and applies defaults.
 *
 * `tokenProvider` is required and validated as a function here rather than
 * discovered to be missing at the first request: a widget that silently sends
 * unauthenticated traffic looks like a backend problem from the customer's
 * side, and the customer is the only party who can fix it.
 *
 * IMPORTANT NOTE (Architecture_Design.excalidraw): the widget does not manage
 * customer passwords or customer authentication. The customer's application
 * owns authentication; the widget only requests the current JWT. Nothing in
 * this file caches, decodes, stores or refreshes a token.
 */
export const resolveWidgetConfig = (config: WidgetConfig): ResolvedWidgetConfig => {
  if (typeof config !== "object" || config === null) {
    throw new Error("AIBusinessCopilot.init requires a configuration object.");
  }

  if (typeof config.applicationId !== "string" || config.applicationId.trim() === "") {
    throw new Error("AIBusinessCopilot.init requires a non-empty applicationId.");
  }

  if (typeof config.tokenProvider !== "function") {
    throw new Error(
      "AIBusinessCopilot.init requires a tokenProvider function. The Copilot has no login of its own: " +
        "your application authenticates the user and returns its own JWT."
    );
  }

  const position = config.position ?? DEFAULT_POSITION;

  if (position !== "bottom-right" && position !== "bottom-left") {
    throw new Error('AIBusinessCopilot.init position must be "bottom-right" or "bottom-left".');
  }

  return {
    applicationId: config.applicationId,
    tokenProvider: config.tokenProvider as TokenProvider,
    apiBaseUrl: config.apiBaseUrl ?? DEFAULT_API_BASE_URL,
    primaryColor: config.theme?.primaryColor ?? DEFAULT_PRIMARY_COLOR,
    position,
    locale: config.locale ?? DEFAULT_LOCALE
  };
};

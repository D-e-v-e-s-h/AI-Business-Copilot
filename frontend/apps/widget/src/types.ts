import type { TokenProvider } from "@copilot/api-client";

/**
 * WIDGET CONFIGURATION (Architecture_Design.excalidraw). The public contract a
 * customer application passes to `AIBusinessCopilot.init(config)`.
 *
 * Note what is absent and must stay absent: no username, no password, no API
 * key, no login URL. The customer's application owns authentication; the widget
 * only asks it for the current JWT through `tokenProvider`.
 */
export interface WidgetConfig {
  applicationId: string;

  tokenProvider: () => Promise<string>;

  apiBaseUrl?: string;

  theme?: {
    primaryColor?: string;
  };

  position?: "bottom-right" | "bottom-left";

  locale?: string;
}

/** `WidgetConfig` after defaults are applied, as the runtime actually uses it. */
export interface ResolvedWidgetConfig {
  applicationId: string;
  tokenProvider: TokenProvider;
  apiBaseUrl: string;
  primaryColor: string;
  position: "bottom-right" | "bottom-left";
  locale: string;
}

/** Returned by `init`, so a host can tear the widget back down. */
export interface WidgetInstance {
  destroy: () => void;
}

export const DEFAULT_API_BASE_URL = "http://localhost:5000";
export const DEFAULT_PRIMARY_COLOR = "#2f5bea";
export const DEFAULT_POSITION = "bottom-right" as const;
export const DEFAULT_LOCALE = "en";

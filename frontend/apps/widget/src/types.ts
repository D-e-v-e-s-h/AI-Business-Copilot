import type { TokenProvider } from "@copilot/api-client";

/**
 * WIDGET CONFIGURATION (Architecture_Design.excalidraw). The public contract a
 * customer application passes to `AIBusinessCopilot.init(config)`.
 *
 * Note what is absent and must stay absent: no username, no password, no API
 * key, no login URL. The customer's application owns authentication; the widget
 * only asks it for the current JWT through `tokenProvider`.
 *
 * Milestone 45 added the presentation options below. Every one is optional and
 * defaulted, so an `init` call written against Milestone 41 keeps working
 * unchanged.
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

  /** Panel heading. */
  title?: string;

  /** Shown in the empty transcript, before the first message. */
  greeting?: string;

  /** Accessible name and tooltip for the floating launcher. */
  launcherLabel?: string;

  /** Composer placeholder. */
  placeholder?: string;

  /** Mount with the panel already open, for a page whose whole purpose is the assistant. */
  defaultOpen?: boolean;

  /**
   * Developer-facing diagnostics, for the host application's own logging or
   * monitoring (Architecture_Design.excalidraw, Milestone 56).
   *
   * It receives the **original** error — the host's own `tokenProvider`
   * rejection, the `ApiError` the shared client built, whatever it was — with
   * its raw message and cause intact. The end user never sees any of that; what
   * the panel renders is the safe sentence `describeError` maps to, and this
   * callback does not change it.
   *
   * The widget has no logging channel of its own by design: it runs inside
   * somebody else's page, and writing to that page's console is not this
   * component's call to make. This is the channel, and it is opt-in.
   */
  onError?: (error: unknown) => void;
}

/** `WidgetConfig` after defaults are applied, as the runtime actually uses it. */
export interface ResolvedWidgetConfig {
  applicationId: string;
  tokenProvider: TokenProvider;
  apiBaseUrl: string;
  primaryColor: string;
  position: "bottom-right" | "bottom-left";
  locale: string;
  title: string;
  greeting: string;
  launcherLabel: string;
  placeholder: string;
  defaultOpen: boolean;
  /** `null` when the host supplied no callback, so the runtime tests one thing rather than two. */
  onError: ((error: unknown) => void) | null;
}

/** Returned by `init`, so a host can tear the widget back down. */
export interface WidgetInstance {
  destroy: () => void;
}

export const DEFAULT_API_BASE_URL = "http://localhost:5000";
export const DEFAULT_PRIMARY_COLOR = "#2f5bea";
export const DEFAULT_POSITION = "bottom-right" as const;
export const DEFAULT_LOCALE = "en";
export const DEFAULT_TITLE = "AI Assistant";
export const DEFAULT_GREETING = "Ask a question about your data to get started.";
export const DEFAULT_LAUNCHER_LABEL = "AI Assistant";
export const DEFAULT_PLACEHOLDER = "Ask a question…";

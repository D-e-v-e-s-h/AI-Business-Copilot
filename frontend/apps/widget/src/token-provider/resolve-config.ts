import type { TokenProvider } from "@copilot/api-client";

import {
  DEFAULT_API_BASE_URL,
  DEFAULT_GREETING,
  DEFAULT_LAUNCHER_LABEL,
  DEFAULT_LOCALE,
  DEFAULT_PLACEHOLDER,
  DEFAULT_POSITION,
  DEFAULT_PRIMARY_COLOR,
  DEFAULT_TITLE,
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
 *
 * The Milestone 45 presentation options are validated the same way — a wrong
 * type throws at `init` rather than rendering `[object Object]` as a heading.
 * Only their *type* is checked; an empty string is a legitimate choice (a host
 * that wants no greeting) and is left alone.
 */

const optionalText = (value: unknown, name: string, fallback: string): string => {
  if (value === undefined) {
    return fallback;
  }

  if (typeof value !== "string") {
    throw new Error(`AIBusinessCopilot.init ${name} must be a string.`);
  }

  return value;
};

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

  if (config.defaultOpen !== undefined && typeof config.defaultOpen !== "boolean") {
    throw new Error("AIBusinessCopilot.init defaultOpen must be a boolean.");
  }

  // Checked at `init` for the same reason `tokenProvider` is: a diagnostics hook
  // that turns out not to be callable is only discovered when something has
  // already gone wrong, which is the worst moment to find out the reporting
  // channel was never wired up.
  if (config.onError !== undefined && typeof config.onError !== "function") {
    throw new Error("AIBusinessCopilot.init onError must be a function.");
  }

  return {
    applicationId: config.applicationId,
    tokenProvider: config.tokenProvider as TokenProvider,
    apiBaseUrl: config.apiBaseUrl ?? DEFAULT_API_BASE_URL,
    primaryColor: config.theme?.primaryColor ?? DEFAULT_PRIMARY_COLOR,
    position,
    locale: config.locale ?? DEFAULT_LOCALE,
    title: optionalText(config.title, "title", DEFAULT_TITLE),
    greeting: optionalText(config.greeting, "greeting", DEFAULT_GREETING),
    launcherLabel: optionalText(config.launcherLabel, "launcherLabel", DEFAULT_LAUNCHER_LABEL),
    placeholder: optionalText(config.placeholder, "placeholder", DEFAULT_PLACEHOLDER),
    defaultOpen: config.defaultOpen ?? false,
    onError: config.onError ?? null
  };
};

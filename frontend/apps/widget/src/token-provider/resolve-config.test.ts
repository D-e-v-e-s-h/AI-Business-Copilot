import { describe, expect, it } from "vitest";

import {
  DEFAULT_API_BASE_URL,
  DEFAULT_GREETING,
  DEFAULT_LAUNCHER_LABEL,
  DEFAULT_LOCALE,
  DEFAULT_PLACEHOLDER,
  DEFAULT_PRIMARY_COLOR,
  DEFAULT_TITLE,
  type WidgetConfig
} from "../types";
import { resolveWidgetConfig } from "./resolve-config";

const minimal = (): WidgetConfig => ({
  applicationId: "app-1",
  tokenProvider: async () => "token"
});

describe("resolveWidgetConfig", () => {
  it("applies every default from a minimal Milestone 41 config", () => {
    // Backward compatibility: the public init() contract did not change, so a
    // call written before the customisation options must still resolve.
    expect(resolveWidgetConfig(minimal())).toMatchObject({
      applicationId: "app-1",
      apiBaseUrl: DEFAULT_API_BASE_URL,
      primaryColor: DEFAULT_PRIMARY_COLOR,
      position: "bottom-right",
      locale: DEFAULT_LOCALE,
      title: DEFAULT_TITLE,
      greeting: DEFAULT_GREETING,
      launcherLabel: DEFAULT_LAUNCHER_LABEL,
      placeholder: DEFAULT_PLACEHOLDER,
      defaultOpen: false,
      // Milestone 56's diagnostics hook is opt-in, so a config written before it
      // existed resolves to "no host logging" rather than to `undefined`.
      onError: null
    });
  });

  it("carries every customisation option through", () => {
    const resolved = resolveWidgetConfig({
      ...minimal(),
      apiBaseUrl: "https://api.example.com",
      theme: { primaryColor: "#ff0000" },
      position: "bottom-left",
      locale: "fr",
      title: "Support",
      greeting: "How can we help?",
      launcherLabel: "Support chat",
      placeholder: "Type here…",
      defaultOpen: true
    });

    expect(resolved).toMatchObject({
      apiBaseUrl: "https://api.example.com",
      primaryColor: "#ff0000",
      position: "bottom-left",
      locale: "fr",
      title: "Support",
      greeting: "How can we help?",
      launcherLabel: "Support chat",
      placeholder: "Type here…",
      defaultOpen: true
    });
  });

  it("treats an empty greeting as a deliberate choice, not a missing value", () => {
    expect(resolveWidgetConfig({ ...minimal(), greeting: "" }).greeting).toBe("");
  });

  it("rejects a missing configuration object", () => {
    expect(() => resolveWidgetConfig(undefined as unknown as WidgetConfig)).toThrow(/configuration object/);
  });

  it("rejects a missing or blank applicationId", () => {
    expect(() => resolveWidgetConfig({ ...minimal(), applicationId: "  " })).toThrow(/applicationId/);
  });

  it("rejects a missing tokenProvider and explains why", () => {
    const config = { applicationId: "app-1" } as unknown as WidgetConfig;

    // The Copilot has no login of its own; this is the one thing the host must
    // supply, and failing at init beats sending anonymous traffic.
    expect(() => resolveWidgetConfig(config)).toThrow(/tokenProvider/);
  });

  it("rejects an unknown position", () => {
    const config = { ...minimal(), position: "top-left" } as unknown as WidgetConfig;

    expect(() => resolveWidgetConfig(config)).toThrow(/bottom-right/);
  });

  it("rejects a non-string customisation value", () => {
    const config = { ...minimal(), title: 42 } as unknown as WidgetConfig;

    expect(() => resolveWidgetConfig(config)).toThrow(/title must be a string/);
  });

  it("rejects a non-boolean defaultOpen", () => {
    const config = { ...minimal(), defaultOpen: "yes" } as unknown as WidgetConfig;

    expect(() => resolveWidgetConfig(config)).toThrow(/defaultOpen/);
  });

  it("rejects a non-function onError", () => {
    const config = { ...minimal(), onError: "log it please" } as unknown as WidgetConfig;

    expect(() => resolveWidgetConfig(config)).toThrow(/onError must be a function/);
  });

  it("carries the host's onError through untouched", () => {
    const onError = (): void => {
      /* never called here: resolving a config reports nothing */
    };

    expect(resolveWidgetConfig({ ...minimal(), onError }).onError).toBe(onError);
  });

  it("neither calls nor inspects the tokenProvider", () => {
    let called = false;
    const resolved = resolveWidgetConfig({
      applicationId: "app-1",
      tokenProvider: async () => {
        called = true;
        return "token";
      }
    });

    // Nothing here caches, decodes, stores or refreshes a token.
    expect(called).toBe(false);
    expect(typeof resolved.tokenProvider).toBe("function");
  });
});

import type { Page } from "@playwright/test";

/**
 * Page-level failure probes.
 *
 * Milestone 58's containment tests assert, in jsdom, that a widget failure puts
 * nothing on `window`'s `error` event, nothing on `unhandledrejection` and
 * nothing on the console. jsdom is not a browser, which is why that milestone
 * recorded browser E2E as the place those claims could actually be observed.
 * These are the listeners that observe them.
 *
 * They are installed as an init script so they are listening before any page
 * script runs — an `error` dispatched during the widget's own bootstrap would
 * otherwise happen before the test could subscribe.
 */

const PROBE_SCRIPT = `(() => {
  const windowErrors = [];
  const unhandledRejections = [];

  window.addEventListener("error", (event) => {
    windowErrors.push(String(event.message ?? "error"));
  });

  window.addEventListener("unhandledrejection", (event) => {
    const reason = event.reason;
    const text = reason instanceof Error ? reason.message : String(reason);

    unhandledRejections.push(text);
  });

  Object.defineProperty(window, "__copilotWindowErrors", { configurable: true, get: () => windowErrors });
  Object.defineProperty(window, "__copilotUnhandledRejections", {
    configurable: true,
    get: () => unhandledRejections
  });
})();`;

export const installFailureProbes = async (page: Page): Promise<void> => {
  await page.addInitScript(PROBE_SCRIPT);
};

/** Messages the page's own `error` event carried — an uncaught exception escaping into the host page. */
export const windowErrors = async (page: Page): Promise<string[]> =>
  page.evaluate(() => (window as unknown as { __copilotWindowErrors?: string[] }).__copilotWindowErrors ?? []);

/** Reasons the page's `unhandledrejection` event carried. */
export const unhandledRejections = async (page: Page): Promise<string[]> =>
  page.evaluate(
    () => (window as unknown as { __copilotUnhandledRejections?: string[] }).__copilotUnhandledRejections ?? []
  );

/**
 * Hostile customer CSS, injected into the host page's own document.
 *
 * This is the claim Milestone 55 explicitly did **not** assert, and said so:
 * jsdom implements the shadow *tree* but no scoped cascade, so "the customer's
 * CSS cannot restyle the widget" was untestable there. A real browser has a real
 * cascade that stops at the shadow boundary, and this is the stylesheet that
 * proves it — the kind of sweeping reset a real site genuinely ships.
 */
export const HOSTILE_PAGE_CSS = `
  * {
    font-size: 41px !important;
    color: rgb(255, 0, 0) !important;
    letter-spacing: 7px !important;
  }

  button {
    display: none !important;
    background: rgb(0, 255, 0) !important;
  }

  textarea, h2, header, form, div {
    visibility: hidden !important;
    border-radius: 0 !important;
  }
`;

export const injectHostileCss = async (page: Page): Promise<void> => {
  await page.addStyleTag({ content: HOSTILE_PAGE_CSS });
};

import { test as base, expect, selectors, type Locator, type Page, type Response } from "@playwright/test";

import { DASHBOARD_BASE_URL, DEMO_HOST_BASE_URL } from "../stub/config";
import { installFailureProbes } from "./probes";
import { ensureShadowSelectorEngine, installShadowCapture, widgetIn } from "./shadow";
import { clearStubRequests, expectNoUnexpectedRequests } from "./stub-client";

/**
 * The shared test harness.
 *
 * Three things happen automatically for every test, and all three have to happen
 * *before* the first navigation:
 *
 *   1. the `copilot=` selector engine is registered (once per worker);
 *   2. the closed-shadow-root capture and the failure probes are installed as
 *      init scripts;
 *   3. the stub's request log is cleared, and asserted clean afterwards.
 *
 * The third is the loud half of "unknown stub routes fail loudly": a page that
 * reaches a route nobody stubbed fails *its own* test by name, rather than
 * quietly rendering an empty state for a 404.
 */

export interface ConsoleRecord {
  type: string;
  text: string;
}

interface Fixtures {
  /** Uncaught exceptions that escaped into the page. */
  pageErrors: string[];
  /** Everything the page wrote to the console, in order. */
  consoleMessages: ConsoleRecord[];
}

interface WorkerFixtures {
  shadowSelectorEngine: void;
}

export const test = base.extend<Fixtures, WorkerFixtures>({
  /**
   * Worker-scoped and automatic, because `selectors.register` has to run before
   * any browser context exists and refuses a second registration of the same
   * name in the same process.
   */
  shadowSelectorEngine: [
    async ({}, use) => {
      await ensureShadowSelectorEngine();
      await use();
    },
    { scope: "worker", auto: true }
  ],

  pageErrors: [
    async ({ page }, use) => {
      const errors: string[] = [];

      page.on("pageerror", (error) => {
        errors.push(error.message);
      });

      await use(errors);
    },
    { auto: true }
  ],

  consoleMessages: [
    async ({ page }, use) => {
      const messages: ConsoleRecord[] = [];

      page.on("console", (message) => {
        messages.push({ type: message.type(), text: message.text() });
      });

      await use(messages);
    },
    { auto: true }
  ],

  page: async ({ page }, use) => {
    await installShadowCapture(page);
    await installFailureProbes(page);
    await clearStubRequests();

    await use(page);

    await expectNoUnexpectedRequests();
  }
});

export { expect, selectors };
export type { Locator, Page };

/**
 * Opens the simulated customer page and waits for the widget to have mounted.
 *
 * The page loads `/widget.js` with `strategy="afterInteractive"` and calls
 * `AIBusinessCopilot.init` from the script's `onReady`, so the widget appears
 * some time after the document does — waiting on the launcher is waiting on the
 * real integration path completing, not on an arbitrary timeout.
 */
export const gotoDemoHost = async (page: Page): Promise<void> => {
  await page.goto(`${DEMO_HOST_BASE_URL}/`);

  await expect(page.getByText("Widget status:")).toBeVisible();
  await expect(launcher(page)).toBeVisible();
};

/**
 * Re-initialises the widget through its own public `init` API — the same call
 * demo-host makes, with a config a test chooses.
 *
 * Nothing about the widget is replaced or stubbed: `init` destroys the previous
 * instance and mounts a new one, exactly as a customer SPA re-running it on
 * navigation would. A `tokenProvider` is required, so one is always supplied.
 */
export const reinitWidget = async (
  page: Page,
  config: { applicationId: string; apiBaseUrl: string; token?: string }
): Promise<void> => {
  await page.evaluate(
    ({ applicationId, apiBaseUrl, token }) => {
      const global = window as unknown as {
        AIBusinessCopilot: {
          init: (options: {
            applicationId: string;
            apiBaseUrl: string;
            tokenProvider: () => Promise<string>;
          }) => unknown;
        };
      };

      global.AIBusinessCopilot.init({
        applicationId,
        apiBaseUrl,
        tokenProvider: async () => token
      });
    },
    { applicationId: config.applicationId, apiBaseUrl: config.apiBaseUrl, token: config.token ?? "e2e-reinit-token" }
  );

  await expect(launcher(page)).toBeVisible();
};

/** The floating launcher, inside the widget's closed shadow root. */
export const launcher = (page: Page): Locator =>
  widgetIn(page).getByRole("button", { name: /AI Assistant$/ });

/** Opens the chat panel and returns a locator scoped to the widget. */
export const openWidgetPanel = async (page: Page): Promise<Locator> => {
  await launcher(page).click();

  const widget = widgetIn(page);

  await expect(widget.getByRole("heading", { name: "AI Assistant" })).toBeVisible();

  return widget;
};

/**
 * The transcript, and the scope every assertion about message text uses.
 *
 * Not cosmetic. Playwright's text engine matches a `<textarea>` by its **value**,
 * and the composer deliberately keeps the typed text until a turn is *accepted*
 * (Milestone 45: a 429, a 400 or a 403 never reaches the use case that stores
 * the message, so clearing on submit would lose it). So between pressing Enter
 * and the answer landing, the message matches twice — once in its own bubble and
 * once in the composer — and an unscoped `getByText` fails strict mode on that
 * frame alone. Scoping to `role="log"` asks the question that was meant: is this
 * in the transcript.
 */
export const transcript = (widget: Locator): Locator => widget.getByRole("log");

/**
 * Sends one chat turn.
 *
 * The composer is a controlled `<textarea>` and the form submits on Enter, which
 * is exactly how a user sends a message — so this drives the real keyboard path
 * rather than clicking a button the widget also offers.
 */
export const sendMessage = async (widget: Locator, message: string): Promise<void> => {
  const composer = widget.getByLabel("Message");

  await composer.fill(message);
  await composer.press("Enter");
};

/**
 * Opens a dashboard route and hands back the navigation response, so a spec can
 * assert the HTTP status as well as what rendered — which is the whole of the
 * not-found claim.
 *
 * The dashboard is served by `next dev` (see `playwright.config.ts` for why the
 * production build cannot authenticate here), which compiles a route the first
 * time it is requested. That is what the generous navigation timeout is for.
 */
export const gotoDashboard = async (page: Page, path = "/dashboard"): Promise<Response | null> =>
  page.goto(`${DASHBOARD_BASE_URL}${path}`, { waitUntil: "domcontentloaded" });

/**
 * The dashboard's main content region, and the scope section assertions use.
 *
 * `next dev` injects its own dev-tools UI into every page — a button whose
 * accessible name is "Open Next.js Dev Tools". Playwright's `getByRole` matches
 * a name by **substring** unless told otherwise, so an unscoped
 * `getByRole("button", { name: "Next" })` resolves to both the pager's control
 * and Next's own, and fails strict mode. Scoping to `<main>` excludes the
 * overlay, which is a sibling of it, and says what was meant anyway.
 */
export const dashboardMain = (page: Page): Locator => page.getByRole("main");

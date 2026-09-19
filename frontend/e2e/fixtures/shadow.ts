import { selectors, type Locator, type Page } from "@playwright/test";

/**
 * Reaching into a **closed** Shadow DOM from a real browser.
 *
 * `apps/widget/src/bootstrap/create-host.ts` attaches with `mode: "closed"`, so
 * `hostElement.shadowRoot` is `null` — for a customer's scripts, which is the
 * point, and for Playwright, which is the problem. Playwright's selector engines
 * run in the page and traverse `element.shadowRoot` like anything else, so the
 * widget's UI is exactly as unreachable to them as it was to jsdom in Milestone 55.
 *
 * The answer is Milestone 55's, generalised to a browser: intercept
 * `Element.prototype.attachShadow` *before any page script runs* and keep the
 * roots it hands back. **`mode: "closed"` ships exactly as written, no production
 * code learns it is under test, and `hostElement.shadowRoot` stays `null`** — the
 * isolation the widget claims is still true, and `widget-shadow-dom.spec.ts`
 * asserts it.
 *
 * Once a *container inside* the root is in hand, everything below it is ordinary
 * DOM: closedness only blocks the `host.shadowRoot` hop. So the engine returns
 * the widget's mount point and every spec chains normal locators — `getByRole`,
 * `getByLabel`, auto-waiting and all — off it.
 */

/** Mirrors `HOST_ELEMENT_ID` in `apps/widget/src/bootstrap/create-host.ts`. */
export const HOST_ELEMENT_ID = "ai-business-copilot-widget-host";

/**
 * Runs before every page script, in every frame.
 *
 * It records **every** shadow root the page attaches, not only the widget's:
 * `next dev`'s error overlay is a custom element with a shadow root of its own,
 * and quietly assuming "the last root is the widget's" would make a spec fail
 * for an unrelated reason the day the overlay appears. The filtering is done by
 * host id, below.
 */
const CAPTURE_SCRIPT = `(() => {
  const captured = [];
  const original = Element.prototype.attachShadow;

  Element.prototype.attachShadow = function attachShadow(init) {
    const root = original.call(this, init);

    captured.push({ host: this, root: root, mode: init && init.mode });

    return root;
  };

  Object.defineProperty(window, "__copilotShadowRoots", {
    configurable: true,
    get: () => captured
  });
})();`;

/**
 * The selector engine, registered once per worker process.
 *
 * `copilot=widget` resolves to the widget's mount point inside its closed root,
 * and `copilot=host` to the host element in the customer's document.
 */
const registerEngine = async (): Promise<void> => {
  await selectors.register(
    "copilot",
    () => {
      const HOST_ID = "ai-business-copilot-widget-host";

      const widgetEntry = (): { host: Element; root: ShadowRoot; mode?: string } | null => {
        const all = (window as unknown as { __copilotShadowRoots?: Array<{ host: Element; root: ShadowRoot; mode?: string }> })
          .__copilotShadowRoots;

        if (all === undefined) {
          return null;
        }

        // Newest first: `init()` replaces rather than stacks, so a re-initialised
        // widget must resolve to the current root and not the discarded one.
        for (let index = all.length - 1; index >= 0; index -= 1) {
          const entry = all[index];

          if (entry !== undefined && entry.host instanceof Element && entry.host.id === HOST_ID) {
            return entry;
          }
        }

        return null;
      };

      const resolve = (selector: string): Element | null => {
        const entry = widgetEntry();

        if (entry === null) {
          return null;
        }

        if (selector === "host") {
          return entry.host;
        }

        if (selector === "widget") {
          // `create-host.ts` appends exactly one element and React renders into
          // it, so this is both a valid container and the whole widget.
          return entry.root.firstElementChild;
        }

        throw new Error(`Unknown copilot selector "${selector}". Use "widget" or "host".`);
      };

      return {
        query: (_root: Element | Document, selector: string) => resolve(selector),
        queryAll: (_root: Element | Document, selector: string) => {
          const element = resolve(selector);

          return element === null ? [] : [element];
        }
      };
    },
    // The engine must see the page's own DOM, not an isolated utility world.
    { contentScript: false }
  );
};

let registration: Promise<void> | null = null;

/**
 * Idempotent per worker process: Playwright refuses a second registration of the
 * same name, and each worker registers exactly once.
 */
export const ensureShadowSelectorEngine = async (): Promise<void> => {
  registration ??= registerEngine();

  await registration;
};

/** Installs the capture before any page script runs. Must be called before the first navigation. */
export const installShadowCapture = async (page: Page): Promise<void> => {
  await page.addInitScript(CAPTURE_SCRIPT);
};

/** Everything inside the widget's closed shadow root, as an ordinary locator to chain off. */
export const widgetIn = (page: Page): Locator => page.locator("copilot=widget");

/** The host element the widget appends to the customer's `document.body`. */
export const widgetHostIn = (page: Page): Locator => page.locator("copilot=host");

/**
 * What a *customer's own script* can see, which is the claim `mode: "closed"`
 * makes. Read through `page.evaluate` deliberately: this is the page's view, not
 * the test harness's.
 */
export const shadowRootVisibleToPage = async (page: Page): Promise<boolean> =>
  page.evaluate((hostId) => {
    const host = document.getElementById(hostId);

    return host !== null && host.shadowRoot !== null;
  }, HOST_ELEMENT_ID);

/** The `mode` the widget actually attached with, as recorded at the moment of attachment. */
export const capturedShadowMode = async (page: Page): Promise<string | null> =>
  page.evaluate((hostId) => {
    const all = (window as unknown as { __copilotShadowRoots?: Array<{ host: Element; mode?: string }> })
      .__copilotShadowRoots;

    if (all === undefined) {
      return null;
    }

    for (let index = all.length - 1; index >= 0; index -= 1) {
      const entry = all[index];

      if (entry !== undefined && entry.host instanceof Element && entry.host.id === hostId) {
        return entry.mode ?? null;
      }
    }

    return null;
  }, HOST_ELEMENT_ID);

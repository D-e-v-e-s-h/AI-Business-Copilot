import { E2E_APPLICATION_ID, STUB_BASE_URL } from "../stub/config";
import { expect, gotoDemoHost, launcher, reinitWidget, test } from "../fixtures/test";
import { HOST_ELEMENT_ID, widgetHostIn } from "../fixtures/shadow";

/**
 * Scenario 1 — the real bundle, loaded the way a customer loads it.
 *
 * demo-host serves `public/widget.js` (copied from `apps/widget/dist` by
 * `scripts/copy-widget.mjs`, and proven fresh by `globalSetup`) through a plain
 * `<Script src="/widget.js">` tag and calls `AIBusinessCopilot.init(config)` from
 * its `onReady`. Nothing in that path is replaced here: no bundler import, no
 * module shim, no hand-mounted React root.
 */

interface BundleResponse {
  status: number;
  contentType: string | null;
  bytes: number;
}

test.describe("widget bundle", () => {
  test("loads through a plain script tag and exposes the public init API", async ({ page }) => {
    const bundles: BundleResponse[] = [];

    page.on("response", (response) => {
      if (new URL(response.url()).pathname !== "/widget.js") {
        return;
      }

      void response
        .body()
        .then((body) => {
          bundles.push({
            status: response.status(),
            contentType: response.headers()["content-type"] ?? null,
            bytes: body.byteLength
          });
        })
        .catch(() => {
          /* a body already discarded by the browser is not this assertion's subject */
        });
    });

    await gotoDemoHost(page);

    await expect(page.getByText("Widget status: ready")).toBeVisible();

    // Polled rather than read directly: the body arrives on its own promise.
    await expect.poll(() => bundles.length).toBe(1);

    const [bundle] = bundles;

    expect(bundle?.status).toBe(200);
    expect(bundle?.contentType).toContain("javascript");
    // The real IIFE bundle carries React; an empty or truncated file would not.
    expect(bundle?.bytes).toBeGreaterThan(100_000);

    const api = await page.evaluate(() => {
      const global = (window as unknown as { AIBusinessCopilot?: Record<string, unknown> }).AIBusinessCopilot;

      return {
        present: global !== undefined,
        init: typeof global?.init,
        destroy: typeof global?.destroy
      };
    });

    expect(api).toEqual({ present: true, init: "function", destroy: "function" });
  });

  test("appends exactly one host element to the customer's page", async ({ page }) => {
    await gotoDemoHost(page);

    await expect(widgetHostIn(page)).toHaveCount(1);
    await expect(page.locator(`#${HOST_ELEMENT_ID}`)).toHaveCount(1);

    // The host is the widget's whole footprint in the customer's document: one
    // element, appended to `body`, resetting every inherited property.
    const host = await page.evaluate((hostId) => {
      const element = document.getElementById(hostId);

      return {
        parent: element?.parentElement?.tagName ?? null,
        position: element?.style.position ?? null,
        zIndex: element?.style.zIndex ?? null,
        styleAttribute: element?.getAttribute("style") ?? null,
        childElementCount: element?.childElementCount ?? null
      };
    }, HOST_ELEMENT_ID);

    expect(host.parent).toBe("BODY");
    expect(host.position).toBe("fixed");
    expect(host.zIndex).toBe("2147483000");

    /**
     * The `all: initial` reset, asserted through the longhands it expands into.
     *
     * Neither `style.getPropertyValue("all")` nor a search for `all: initial` in
     * the style attribute works, and both for the same reason: Chromium expands
     * the shorthand on assignment, so the inline style holds several hundred
     * longhands set to `initial` — followed by the `position`, `z-index` and
     * `inset` that `create-host.ts` sets after it. The shorthand only serialises
     * back as `all` while *every* longhand still shares that value, which those
     * three lines immediately stop being true.
     *
     * So the reset is asserted on the inherited properties it exists to stop —
     * the ones a customer's page would otherwise leak into the widget.
     */
    const inlineStyle = host.styleAttribute ?? "";

    for (const longhand of ["color: initial", "font: initial", "letter-spacing: initial", "visibility: initial"]) {
      expect(inlineStyle).toContain(longhand);
    }

    // Everything it renders lives in the shadow root, so the host has no light children.
    expect(host.childElementCount).toBe(0);
  });

  test("re-initialising replaces the widget rather than stacking a second one", async ({ page }) => {
    await gotoDemoHost(page);

    await expect(widgetHostIn(page)).toHaveCount(1);

    await reinitWidget(page, { applicationId: E2E_APPLICATION_ID, apiBaseUrl: STUB_BASE_URL });

    await expect(page.locator(`#${HOST_ELEMENT_ID}`)).toHaveCount(1);
    await expect(launcher(page)).toBeVisible();
  });

  test("destroy() removes the widget and leaves the customer's page intact", async ({ page }) => {
    await gotoDemoHost(page);

    await page.evaluate(() => {
      (window as unknown as { AIBusinessCopilot: { destroy: () => void } }).AIBusinessCopilot.destroy();
    });

    await expect(page.locator(`#${HOST_ELEMENT_ID}`)).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Northwind Supplies", level: 1 })).toBeVisible();
  });
});

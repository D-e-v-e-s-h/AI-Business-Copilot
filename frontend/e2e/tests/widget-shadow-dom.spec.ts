import { expect, gotoDemoHost, openWidgetPanel, test } from "../fixtures/test";
import { capturedShadowMode, HOST_ELEMENT_ID, shadowRootVisibleToPage, widgetIn } from "../fixtures/shadow";

/**
 * Scenario 2 — the closed Shadow DOM, in a real browser.
 *
 * jsdom implements the shadow *tree*, so Milestone 55 could already assert most
 * of this. What a browser adds is that the closedness is real rather than
 * emulated, and that the test harness reaching inside does not change what the
 * customer's own scripts can see: the capture in `fixtures/shadow.ts` keeps the
 * root it is handed, and `hostElement.shadowRoot` is still `null` from the page.
 */

test.beforeEach(async ({ page }) => {
  await gotoDemoHost(page);
});

test.describe("shadow DOM isolation", () => {
  test("attaches a closed root the customer's scripts cannot reach", async ({ page }) => {
    expect(await capturedShadowMode(page)).toBe("closed");
    // The property a customer's script would use. Still null, with the harness
    // installed — the interception keeps the root, it does not open it.
    expect(await shadowRootVisibleToPage(page)).toBe(false);
  });

  test("keeps the widget's elements out of the customer's document", async ({ page }) => {
    const widget = await openWidgetPanel(page);

    // Present inside the root…
    await expect(widget.getByLabel("Message")).toBeVisible();
    await expect(widget.getByRole("heading", { name: "AI Assistant" })).toBeVisible();

    // …and absent from the light DOM the customer's page can query.
    const lightDom = await page.evaluate(() => ({
      textareas: document.querySelectorAll("textarea").length,
      headings: Array.from(document.querySelectorAll("h1, h2, h3")).map((element) => element.textContent),
      buttonsInBody: document.querySelectorAll("body > button").length
    }));

    expect(lightDom.textareas).toBe(0);
    expect(lightDom.headings).not.toContain("AI Assistant");
    expect(lightDom.buttonsInBody).toBe(0);
  });

  test("adds no stylesheet to the customer's page and none inside the root", async ({ page }) => {
    await openWidgetPanel(page);

    /**
     * The widget styles itself entirely through inline `style` attributes from
     * `packages/ui/src/tokens.ts`. Two consequences are asserted here, and both
     * matter to a page the widget does not own: nothing of its own is added to
     * the customer's `<head>`, and there is no `<style>` or `<link>` inside the
     * root either, so there is no stylesheet to leak in either direction.
     */
    const stylesheets = await page.evaluate((hostId) => {
      const headEntries = Array.from(document.head.querySelectorAll("style, link[rel='stylesheet']")).map(
        (element) => `${element.tagName}:${element.getAttribute("href") ?? element.textContent ?? ""}`
      );

      return {
        headMentioningWidget: headEntries.filter((entry) => entry.toLowerCase().includes("copilot")),
        hostHasStyleAttribute: (document.getElementById(hostId)?.getAttribute("style") ?? "").length > 0
      };
    }, HOST_ELEMENT_ID);

    expect(stylesheets.headMentioningWidget).toEqual([]);
    expect(stylesheets.hostHasStyleAttribute).toBe(true);

    // Inside the root: no stylesheet element at all, and the visible controls
    // carry their styling on the element.
    await expect(widgetIn(page).locator("style")).toHaveCount(0);
    await expect(widgetIn(page).locator("link")).toHaveCount(0);

    const launcherStyle = await widgetIn(page)
      .getByRole("button", { name: /AI Assistant$/ })
      .getAttribute("style");

    expect(launcherStyle ?? "").toContain("border-radius");
  });
});

import { expect, gotoDemoHost, launcher, openWidgetPanel, test } from "../fixtures/test";
import { injectHostileCss } from "../fixtures/probes";
import { widgetIn } from "../fixtures/shadow";

/**
 * Scenario 3 — real CSS isolation. **The reason this milestone exists.**
 *
 * Milestone 55 recorded this precisely: jsdom "implements the shadow tree but
 * not style scoping — there is no cascade that stops at a shadow boundary — so
 * 'the customer's CSS cannot restyle the widget' is untestable here and is
 * **not** asserted". A real browser has that cascade, so it can be.
 *
 * Every test below asserts the **control first**: the hostile stylesheet is
 * proven to have taken effect on the host page's own elements before anything is
 * claimed about the widget's. Without that, a typo'd selector would make the
 * whole file pass while proving nothing at all.
 */

const HOSTILE_FONT_SIZE = "41px";
const HOSTILE_COLOR = "rgb(255, 0, 0)";
const HOSTILE_LETTER_SPACING = "7px";

test.describe("CSS isolation from the host page", () => {
  test("a sweeping customer stylesheet restyles the page and not the widget", async ({ page }) => {
    await gotoDemoHost(page);
    await injectHostileCss(page);

    // --- Control: the stylesheet really did apply, to the customer's own page.
    const hostHeading = page.getByRole("heading", { name: "Northwind Supplies", level: 1 });
    const hostStyles = await hostHeading.evaluate((element) => {
      const computed = getComputedStyle(element);

      return { fontSize: computed.fontSize, color: computed.color, letterSpacing: computed.letterSpacing };
    });

    expect(hostStyles.fontSize).toBe(HOSTILE_FONT_SIZE);
    expect(hostStyles.color).toBe(HOSTILE_COLOR);
    expect(hostStyles.letterSpacing).toBe(HOSTILE_LETTER_SPACING);

    // --- The claim: none of it crossed the shadow boundary.
    const widget = await openWidgetPanel(page);
    const panelHeading = widget.getByRole("heading", { name: "AI Assistant" });

    const widgetStyles = await panelHeading.evaluate((element) => {
      const computed = getComputedStyle(element);

      return { fontSize: computed.fontSize, color: computed.color, letterSpacing: computed.letterSpacing };
    });

    expect(widgetStyles.fontSize).not.toBe(HOSTILE_FONT_SIZE);
    expect(widgetStyles.color).not.toBe(HOSTILE_COLOR);
    expect(widgetStyles.letterSpacing).not.toBe(HOSTILE_LETTER_SPACING);
  });

  test("`button { display: none }` on the page does not remove the launcher", async ({ page }) => {
    await gotoDemoHost(page);

    // Control: the rule is in force in the customer's document.
    await injectHostileCss(page);

    const pageButtonHidden = await page.evaluate(() => {
      const probe = document.createElement("button");

      probe.textContent = "probe";
      document.body.append(probe);

      const display = getComputedStyle(probe).display;

      probe.remove();

      return display;
    });

    expect(pageButtonHidden).toBe("none");

    // The claim: the widget's own button is untouched and still operable.
    await expect(launcher(page)).toBeVisible();

    const launcherDisplay = await launcher(page).evaluate((element) => getComputedStyle(element).display);

    expect(launcherDisplay).not.toBe("none");

    await launcher(page).click();
    await expect(widgetIn(page).getByRole("heading", { name: "AI Assistant" })).toBeVisible();
  });

  test("`visibility: hidden` on the page does not hide the composer", async ({ page }) => {
    await gotoDemoHost(page);
    await injectHostileCss(page);

    // Control: a textarea in the customer's document is hidden by the rule.
    const pageTextareaVisibility = await page.evaluate(() => {
      const probe = document.createElement("textarea");

      document.body.append(probe);

      const visibility = getComputedStyle(probe).visibility;

      probe.remove();

      return visibility;
    });

    expect(pageTextareaVisibility).toBe("hidden");

    // The claim: the widget's composer is visible and can be typed into.
    const widget = await openWidgetPanel(page);
    const composer = widget.getByLabel("Message");

    await expect(composer).toBeVisible();
    expect(await composer.evaluate((element) => getComputedStyle(element).visibility)).toBe("visible");

    await composer.fill("still typeable");
    await expect(composer).toHaveValue("still typeable");
  });
});

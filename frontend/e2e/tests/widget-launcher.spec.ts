import { expect, gotoDemoHost, launcher, test, transcript } from "../fixtures/test";
import { widgetIn } from "../fixtures/shadow";

/**
 * Scenario 4 — the launcher and the panel.
 *
 * The one control a customer's end user sees before anything else, driven with
 * real pointer events against a real layout.
 */

test.describe("launcher and panel", () => {
  test("starts closed, with a name that states the action it performs", async ({ page }) => {
    await gotoDemoHost(page);

    const button = launcher(page);

    await expect(button).toHaveAttribute("aria-expanded", "false");
    await expect(button).toHaveAccessibleName("Open AI Assistant");

    // Nothing of the panel is rendered while closed.
    await expect(widgetIn(page).getByRole("heading", { name: "AI Assistant" })).toHaveCount(0);
    await expect(widgetIn(page).getByLabel("Message")).toHaveCount(0);
  });

  test("opens on click and reports the state it is now in", async ({ page }) => {
    await gotoDemoHost(page);

    await launcher(page).click();

    const widget = widgetIn(page);

    await expect(widget.getByRole("heading", { name: "AI Assistant" })).toBeVisible();
    await expect(launcher(page)).toHaveAttribute("aria-expanded", "true");
    await expect(launcher(page)).toHaveAccessibleName("Close AI Assistant");

    // The empty transcript shows the greeting rather than a loading state: the
    // widget reads no history, so there is nothing to wait for.
    await expect(transcript(widget).getByText("Ask a question about your data to get started.")).toBeVisible();
  });

  test("closes from the launcher", async ({ page }) => {
    await gotoDemoHost(page);

    await launcher(page).click();
    await expect(widgetIn(page).getByRole("heading", { name: "AI Assistant" })).toBeVisible();

    await launcher(page).click();

    await expect(widgetIn(page).getByRole("heading", { name: "AI Assistant" })).toHaveCount(0);
    await expect(launcher(page)).toHaveAttribute("aria-expanded", "false");
  });

  test("closes from the panel's own control", async ({ page }) => {
    await gotoDemoHost(page);

    await launcher(page).click();

    const widget = widgetIn(page);

    await widget.getByRole("button", { name: "Close", exact: true }).click();

    await expect(widget.getByRole("heading", { name: "AI Assistant" })).toHaveCount(0);
    await expect(launcher(page)).toHaveAttribute("aria-expanded", "false");
    // The launcher survives its panel, which is what makes the widget reopenable.
    await expect(launcher(page)).toBeVisible();
  });

  test("the panel is positioned within the viewport it was given", async ({ page }) => {
    await gotoDemoHost(page);
    await launcher(page).click();

    const panelBox = await widgetIn(page).getByRole("heading", { name: "AI Assistant" }).boundingBox();
    const viewport = page.viewportSize();

    expect(panelBox).not.toBeNull();
    expect(viewport).not.toBeNull();

    // A real layout, which jsdom has none of: the panel is on screen rather than
    // merely present in the tree.
    expect(panelBox!.x).toBeGreaterThanOrEqual(0);
    expect(panelBox!.y).toBeGreaterThanOrEqual(0);
    expect(panelBox!.x + panelBox!.width).toBeLessThanOrEqual(viewport!.width);
    expect(panelBox!.y + panelBox!.height).toBeLessThanOrEqual(viewport!.height);
  });
});

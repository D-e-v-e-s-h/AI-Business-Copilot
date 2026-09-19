import { dashboardMain, expect, gotoDashboard, test, type Page } from "../fixtures/test";

/**
 * Scenario 11 — `@copilot/ui`'s `Dialog` keyboard behaviour, in a real focus
 * model.
 *
 * Milestone 55 found the component announcing `aria-modal="true"` while
 * implementing no Escape handler and no focus management, and Milestone 56 added
 * both — with twelve jsdom tests. jsdom has no real focus ring, no real tab
 * order and no platform default for which elements are tabbable; Chromium has
 * all three. This is the same behaviour asserted where it actually has to hold.
 *
 * The dialog under test is the dashboard's create-application dialog, which is
 * one of the five real consumers rather than a fixture written for the test.
 */

test.beforeEach(async ({ page }) => {
  await gotoDashboard(page, "/applications");

  /**
   * Waiting on the **rows**, not on the heading.
   *
   * The heading is server-rendered and appears before React has hydrated, and a
   * click that lands in that window does nothing at all — the button has no
   * handler attached yet. The rows only exist once the client bundle has
   * hydrated *and* TanStack Query has resolved the listing, so waiting for one
   * is waiting for a page that can actually respond.
   */
  await expect(dashboardMain(page).getByRole("link", { name: "Northwind Supplies" })).toBeVisible();
});

const openDialog = async (page: Page) => {
  const opener = dashboardMain(page).getByRole("button", { name: "New application" });

  await opener.click();

  const dialog = page.getByRole("dialog");

  await expect(dialog).toBeVisible();

  return { dialog, opener };
};

test.describe("dialog keyboard accessibility", () => {
  test("is named by its own heading", async ({ page }) => {
    const { dialog } = await openDialog(page);

    await expect(dialog).toHaveAttribute("aria-modal", "true");
    await expect(dialog).toHaveAccessibleName("New application");
  });

  test("moves focus into the dialog when it opens", async ({ page }) => {
    const { dialog } = await openDialog(page);

    // The first focusable control, not the container: the container is a
    // fallback for a dialog with nothing focusable inside.
    await expect(dialog.getByLabel("Application name")).toBeFocused();
  });

  test("Tab wraps at the end and Shift+Tab wraps at the start", async ({ page }) => {
    const { dialog } = await openDialog(page);

    const firstField = dialog.getByLabel("Application name");
    const cancel = dialog.getByRole("button", { name: "Cancel" });

    await expect(firstField).toBeFocused();

    // Backwards from the first control lands on the last one, rather than
    // escaping to the page behind the dialog.
    await page.keyboard.press("Shift+Tab");
    await expect(cancel).toBeFocused();

    // Forwards from the last control comes back to the first.
    await page.keyboard.press("Tab");
    await expect(firstField).toBeFocused();
  });

  test("keeps focus inside the dialog across a full forward cycle", async ({ page }) => {
    const { dialog } = await openDialog(page);

    // Twenty presses is comfortably more than the form has controls, so the
    // trap has to have wrapped at least once.
    for (let press = 0; press < 20; press += 1) {
      await page.keyboard.press("Tab");

      const insideDialog = await page.evaluate(() => {
        const active = document.activeElement;
        const dialogElement = document.querySelector("[role='dialog']");

        return active !== null && dialogElement !== null && dialogElement.contains(active);
      });

      expect(insideDialog, `focus left the dialog after ${String(press + 1)} Tab presses`).toBe(true);
    }

    await expect(dialog).toBeVisible();
  });

  test("Escape closes it exactly once and returns focus to the control that opened it", async ({ page }) => {
    const { dialog, opener } = await openDialog(page);

    await page.keyboard.press("Escape");

    await expect(dialog).toHaveCount(0);
    await expect(opener).toBeFocused();

    // A second Escape with no dialog open changes nothing — there is no
    // document-level listener left behind.
    await page.keyboard.press("Escape");

    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Applications", level: 1 })).toBeVisible();
  });

  test("a key that is not Escape does not close it", async ({ page }) => {
    const { dialog } = await openDialog(page);

    // Deliberately not Enter: focus is inside a `<form>`, and Enter in a text
    // field is an implicit submit — which would test the create mutation rather
    // than the dialog's key handling.
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("a");

    await expect(dialog).toBeVisible();
  });
});

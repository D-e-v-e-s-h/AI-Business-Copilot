import { expect, gotoDashboard, test } from "../fixtures/test";

/**
 * Scenario 12 — an unmatched dashboard URL.
 *
 * Milestone 58 kept `app/not-found.tsx` only after proving it reachable: this
 * Next version's documentation ties `not-found.js` to the `notFound()` function,
 * which this app calls nowhere, and routes unmatched URLs to an experimental,
 * config-gated `global-not-found.js` — so the file looked like it might be dead
 * code. It was built, served and probed by hand, and the answer was HTTP 404
 * with the component rendered.
 *
 * That probe is what this spec turns into a standing assertion. It is also the
 * only claim in this suite that needs a real HTTP **status**, which no jsdom
 * suite can produce: `next build` decides it, not a component.
 */

test.describe("unmatched URL", () => {
  test("answers 404 and renders the not-found page", async ({ page }) => {
    const response = await gotoDashboard(page, "/definitely-not-a-route");

    expect(response).not.toBeNull();
    expect(response?.status()).toBe(404);

    await expect(page.getByRole("heading", { name: "Page not found", level: 1 })).toBeVisible();
    await expect(
      page.getByText("That page does not exist. It may have been moved, or the address may be mistyped.")
    ).toBeVisible();
  });

  test("offers a way back, and it works", async ({ page }) => {
    await gotoDashboard(page, "/definitely-not-a-route");

    await page.getByRole("link", { name: "Go to the dashboard" }).click();

    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByRole("heading", { name: "Dashboard", level: 1 })).toBeVisible();
  });

  test("a 404 is an answer rather than a failure", async ({ page, pageErrors }) => {
    await gotoDashboard(page, "/definitely-not-a-route");

    await expect(page.getByRole("heading", { name: "Page not found", level: 1 })).toBeVisible();

    // No error boundary, no recovery control, no reference id: the reader asked
    // for something that does not exist.
    await expect(page.getByRole("button", { name: "Try again" })).toHaveCount(0);
    await expect(page.getByRole("alert")).toHaveCount(0);
    expect(pageErrors).toEqual([]);
  });
});

import { expect, gotoDashboard, test } from "../fixtures/test";

/**
 * Scenario 9 — navigation across the canvas's nine dashboard sections, in a real
 * browser with a real router and real history.
 *
 * jsdom mounts one feature at a time and never involves the App Router, so
 * "clicking the sidebar reaches the section" and "Back returns to the previous
 * one" are claims no existing suite makes. Every section below renders against
 * the stub through the real `@copilot/api-client`; a section that reached a
 * route the stub does not implement fails this test by name, through
 * `expectNoUnexpectedRequests`.
 */

/**
 * Each first visit compiles the route in `next dev`. Nine of them do not fit in
 * the default budget on a cold two-core runner, and stretching the budget is the
 * honest fix — the alternative is a retry that hides a genuine hang.
 */
test.setTimeout(300_000);

const SECTIONS = [
  { label: "Dashboard", path: "/dashboard", heading: "Dashboard" },
  { label: "Applications", path: "/applications", heading: "Applications" },
  { label: "Chat", path: "/chat", heading: "Chat" },
  { label: "Reports", path: "/reports", heading: "Reports" },
  { label: "Analytics", path: "/analytics", heading: "Analytics" },
  { label: "Activity Logs", path: "/activity-logs", heading: "Activity Logs" },
  { label: "Notifications", path: "/notifications", heading: "Notifications" },
  { label: "Access Control", path: "/access-control", heading: "Access Control" }
] as const;

test.describe("dashboard navigation", () => {
  test("the sidebar reaches every section", async ({ page }) => {
    await gotoDashboard(page);

    const sidebar = page.getByRole("navigation", { name: "Dashboard sections" });

    await expect(page.getByRole("heading", { name: "Dashboard", level: 1 })).toBeVisible();

    for (const section of SECTIONS) {
      await sidebar.getByRole("link", { name: section.label, exact: true }).click();

      await expect(page).toHaveURL(new RegExp(`${section.path}$`));
      await expect(page.getByRole("heading", { name: section.heading, level: 1 })).toBeVisible();

      // The layout the canvas names — sidebar, header, main content — survives
      // every navigation rather than being re-rendered per page.
      await expect(sidebar).toBeVisible();
    }

    /**
     * Settings is the one section with no `<h1>`: it is an explicit Milestone 41
     * placeholder, still blocked on a canvas decision rather than on effort, and
     * it renders a `Card` whose heading is an `<h2>`. Asserting the placeholder
     * rather than pretending it is a feature.
     */
    await sidebar.getByRole("link", { name: "Settings", exact: true }).click();

    await expect(page).toHaveURL(/\/settings$/);
    await expect(page.getByRole("heading", { name: "Settings", level: 2 })).toBeVisible();
    await expect(
      page.getByText("No backend settings endpoint is defined for this section yet.")
    ).toBeVisible();
  });

  test("browser history moves back through the sections that were visited", async ({ page }) => {
    await gotoDashboard(page);

    const sidebar = page.getByRole("navigation", { name: "Dashboard sections" });

    await sidebar.getByRole("link", { name: "Applications", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Applications", level: 1 })).toBeVisible();

    await sidebar.getByRole("link", { name: "Notifications", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Notifications", level: 1 })).toBeVisible();

    await page.goBack();

    await expect(page).toHaveURL(/\/applications$/);
    await expect(page.getByRole("heading", { name: "Applications", level: 1 })).toBeVisible();

    await page.goForward();

    await expect(page).toHaveURL(/\/notifications$/);
    await expect(page.getByRole("heading", { name: "Notifications", level: 1 })).toBeVisible();
  });
});

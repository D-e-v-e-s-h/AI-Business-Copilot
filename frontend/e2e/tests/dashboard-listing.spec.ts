import { applications } from "../stub/data";
import { DASHBOARD_DEV_TOKEN } from "../stub/config";
import { dashboardMain, expect, gotoDashboard, test } from "../fixtures/test";
import { requestsTo } from "../fixtures/stub-client";

/**
 * Scenario 10 — a real listing, fetched by the real API client, in a real
 * browser.
 *
 * The chain under test is the one the canvas draws and nothing is replaced in
 * it: Page → Feature Hook → TanStack Query → `@copilot/api-client` → HTTP. Only
 * the server at the far end is the stub, and its answers are the frozen
 * Chapter 9 envelopes.
 */

const INTEGRATIONS_PATH = "/api/integrations";

test.beforeEach(async ({ page }) => {
  await gotoDashboard(page, "/applications");
  await expect(page.getByRole("heading", { name: "Applications", level: 1 })).toBeVisible();
});

test.describe("applications listing", () => {
  test("renders a page of rows from the envelope the backend contract defines", async ({ page }) => {
    const main = dashboardMain(page);

    await expect(main.getByRole("link", { name: "Northwind Supplies" })).toBeVisible();
    await expect(main.getByRole("link", { name: "Application 20" })).toBeVisible();
    // Page two's rows are not on page one.
    await expect(main.getByRole("link", { name: "Application 21" })).toHaveCount(0);

    await expect(main.getByText(`Page 1 of 2 · ${String(applications.length)} applications`)).toBeVisible();

    const listings = await requestsTo(INTEGRATIONS_PATH);
    const first = listings.find((request) => request.query.limit === "20");

    expect(first?.query).toEqual({ page: "1", limit: "20" });
    // Every request carries the token the host supplied — the dashboard has no
    // login of its own and stores nothing.
    expect(first?.authorization).toBe(`Bearer ${DASHBOARD_DEV_TOKEN}`);
  });

  test("the status filter is sent as a query parameter, not applied client-side", async ({ page }) => {
    const main = dashboardMain(page);

    await expect(main.getByRole("link", { name: "Northwind Supplies" })).toBeVisible();

    await main.getByLabel("Status").selectOption("FAILED");

    const failed = applications.filter((application) => application.status === "FAILED");

    await expect(main.getByText(`Page 1 of 1 · ${String(failed.length)} applications`)).toBeVisible();

    const filtered = (await requestsTo(INTEGRATIONS_PATH)).filter((request) => request.query.status === "FAILED");

    expect(filtered).not.toHaveLength(0);
    expect(filtered[0]?.query).toEqual({ page: "1", limit: "20", status: "FAILED" });

    // No FAILED row is one of the ACTIVE ones, so the page genuinely changed.
    await expect(main.getByRole("link", { name: "Northwind Supplies" })).toHaveCount(0);
  });

  test("the pager requests the next page and reports the page it asked for", async ({ page }) => {
    const main = dashboardMain(page);

    await expect(main.getByText("Page 1 of 2 · 25 applications")).toBeVisible();

    await main.getByRole("button", { name: "Next", exact: true }).click();

    await expect(main.getByText("Page 2 of 2 · 25 applications")).toBeVisible();
    await expect(main.getByRole("link", { name: "Application 21" })).toBeVisible();
    await expect(main.getByRole("link", { name: "Northwind Supplies" })).toHaveCount(0);

    const second = (await requestsTo(INTEGRATIONS_PATH)).filter((request) => request.query.page === "2");

    expect(second[0]?.query).toEqual({ page: "2", limit: "20" });

    await main.getByRole("button", { name: "Previous", exact: true }).click();

    await expect(main.getByText("Page 1 of 2 · 25 applications")).toBeVisible();
    await expect(main.getByRole("link", { name: "Northwind Supplies" })).toBeVisible();
  });
});

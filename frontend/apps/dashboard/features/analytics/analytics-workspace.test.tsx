import { describe, expect, it } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Analytics } from "@copilot/types";

import { createApiStub, fails, forbidden, ok, paged } from "../../test/api-stub";
import { anApplication } from "../../test/fixtures";
import { renderWithProviders } from "../../test/harness";
import { AnalyticsWorkspace } from "./analytics-workspace";

/**
 * Analytics has two modes because the backend has two routes, not one route
 * with a filter: the company-wide listing is paginated, and the per-application
 * one takes a range and a cap and answers with a bare array.
 *
 * Milestone 47's review found the per-application filters being reset in a
 * `useEffect`, which fired one request carrying the *previous* application's
 * date range before the reset landed. The fix was a `key`-based remount, and
 * that is what the first test here pins - by asserting on what was sent, which
 * is where the defect was visible.
 */

const APPLICATIONS = "/api/integrations";
const ANALYTICS = "/api/analytics";
const forApplication = (applicationId: string): string => `${ANALYTICS}/application/${applicationId}`;

const snapshot = (id: string, applicationId: string): Analytics => ({
  analyticsId: id,
  companyId: "co_1",
  applicationId,
  date: "2026-01-01",
  metrics: [{ key: "sales", label: "Sales", value: 120 }],
  aiSummary: "Sales rose.",
  status: "READY",
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z"
});

/**
 * The selector is disabled and holds only "All applications" until the
 * application listing answers, so a test has to wait for the option it is about
 * to choose rather than for the control.
 */
const selectApplication = async (name: string): Promise<void> => {
  await screen.findByRole("option", { name });
  await userEvent.selectOptions(screen.getByRole("combobox", { name: /Application/ }), name);
};

const workingStub = () =>
  createApiStub()
    .get(
      APPLICATIONS,
      paged(
        [
          anApplication({ integrationId: "app_a", applicationName: "Shop" }),
          anApplication({ integrationId: "app_b", applicationName: "CRM" })
        ],
        { total: 2, limit: 100 }
      )
    )
    .get(ANALYTICS, paged([snapshot("an_1", "app_a")], { total: 1 }))
    // The per-application route answers with a bare array and no pagination.
    .get(forApplication("app_a"), ok([snapshot("an_1", "app_a")]))
    .get(forApplication("app_b"), ok([snapshot("an_2", "app_b")]));

describe("switching applications", () => {
  it("does not carry one application's date range onto the next", async () => {
    const stub = workingStub();

    renderWithProviders(<AnalyticsWorkspace />, { stub });

    await selectApplication("Shop");
    await waitFor(() => {
      expect(stub.callsTo("GET", forApplication("app_a"))).not.toHaveLength(0);
    });

    await userEvent.type(screen.getByLabelText("From"), "2026-01-01");
    await waitFor(() => {
      expect(stub.callsTo("GET", forApplication("app_a")).at(-1)?.query).toMatchObject({ from: "2026-01-01" });
    });

    await selectApplication("CRM");

    await waitFor(() => {
      expect(stub.callsTo("GET", forApplication("app_b"))).not.toHaveLength(0);
    });

    // Every request for the second application, including the first one, went
    // out with no range at all. An effect-based reset fired one carrying
    // `from=2026-01-01` before it ran.
    for (const call of stub.callsTo("GET", forApplication("app_b"))) {
      expect(call.query).not.toHaveProperty("from");
      expect(call.query).not.toHaveProperty("to");
    }
    expect(screen.getByLabelText("From")).toHaveValue("");
  });

  it("does not carry one application's cap onto the next", async () => {
    const stub = workingStub();

    renderWithProviders(<AnalyticsWorkspace />, { stub });

    await selectApplication("Shop");
    await screen.findByLabelText("Show");

    await userEvent.selectOptions(screen.getByLabelText("Show"), "7");
    await waitFor(() => {
      expect(stub.callsTo("GET", forApplication("app_a")).at(-1)?.query).toMatchObject({ limit: "7" });
    });

    await selectApplication("CRM");

    await waitFor(() => {
      expect(stub.callsTo("GET", forApplication("app_b"))).not.toHaveLength(0);
    });
    expect(stub.callsTo("GET", forApplication("app_b"))[0]?.query).toMatchObject({ limit: "30" });
  });

  it("omits an unset range entirely, since the DTO is strict and rejects from=", async () => {
    const stub = workingStub();

    renderWithProviders(<AnalyticsWorkspace />, { stub });

    await selectApplication("Shop");

    await waitFor(() => {
      expect(stub.callsTo("GET", forApplication("app_a"))[0]?.query).toEqual({ limit: "30" });
    });
  });

  it("sends no applicationId on the company-wide route, which does not accept one", async () => {
    const stub = workingStub();

    renderWithProviders(<AnalyticsWorkspace />, { stub });
    await screen.findByRole("combobox", { name: /Application/ });

    await waitFor(() => {
      expect(stub.callsTo("GET", ANALYTICS)).not.toHaveLength(0);
    });
    expect(stub.callsTo("GET", ANALYTICS)[0]?.query).not.toHaveProperty("applicationId");
  });
});

describe("failures", () => {
  it("answers a 403 with the role panel rather than an error card", async () => {
    const stub = workingStub().get(ANALYTICS, forbidden());

    renderWithProviders(<AnalyticsWorkspace />, { stub });

    expect(await screen.findByText("Your role does not include analytics access")).toBeInTheDocument();
  });

  it("reports anything else with the backend's own message", async () => {
    const stub = workingStub().get(ANALYTICS, fails(429, "RATE_LIMITED", "Too many requests."));

    renderWithProviders(<AnalyticsWorkspace />, { stub });

    expect(await screen.findByText("Too many requests.")).toBeInTheDocument();
    expect(screen.queryByText("Your role does not include analytics access")).not.toBeInTheDocument();
  });

  it("degrades to application ids when the application listing is refused", async () => {
    // A reader can hold analytics:view without integration:view; the snapshots
    // are still worth showing.
    const stub = workingStub().get(APPLICATIONS, forbidden());

    renderWithProviders(<AnalyticsWorkspace />, { stub });

    expect(await screen.findByText(/snapshots are shown by application id/)).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: /Application/ })).toBeDisabled();
    // The company-wide listing still loaded.
    expect(await screen.findByText("app_a")).toBeInTheDocument();
  });
});

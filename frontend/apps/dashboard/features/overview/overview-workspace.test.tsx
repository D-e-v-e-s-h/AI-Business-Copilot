import { describe, expect, it } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import { createApiStub, fails, forbidden, paged, type ApiStub } from "../../test/api-stub";
import { anApplication } from "../../test/fixtures";
import { renderWithProviders } from "../../test/harness";
import { OverviewWorkspace } from "./overview-workspace";

/**
 * The Dashboard Overview's whole reason for existing: six tiles across five
 * permissions, no default role holding all of them, and tiles that therefore
 * have to fail independently.
 *
 * Every figure on this page is a `pagination.total` a real listing returned for
 * the exact query sent, or notifications' server-computed `unreadCount`.
 * Nothing is summed - which is why the applications headline is asserted
 * against the unfiltered total rather than against the four status counts
 * beside it.
 */

const INTEGRATIONS = "/api/integrations";
const NOTIFICATIONS = "/api/notifications";
const ROLES = "/api/access-control/roles";
const ACTIVITY_LOGS = "/api/activity-logs";
const REPORTS = "/api/reports";
const ANALYTICS = "/api/analytics";

/** The five application counts, each answering with its own total. */
const applicationCounts = (totals: Record<string, number>) => (call: { query: Record<string, string> }) => {
  const status = call.query.status;

  if (status === undefined && call.query.limit === "100") {
    // The shared name lookup the report and analytics rows use.
    return paged([anApplication()], { total: 1, limit: 100 });
  }

  return paged([], { total: totals[status ?? "total"] ?? 0, limit: 1 });
};

const workingStub = (): ApiStub =>
  createApiStub()
    .get(
      INTEGRATIONS,
      applicationCounts({ total: 9, PENDING: 1, ACTIVE: 5, INACTIVE: 2, FAILED: 1 })
    )
    .get(NOTIFICATIONS, paged([], { total: 0, limit: 1 }, { unreadCount: 4 }))
    .get(ROLES, paged([], { total: 3, limit: 1 }))
    .get(ACTIVITY_LOGS, paged([], { total: 0, limit: 5 }))
    .get(REPORTS, paged([], { total: 0, limit: 5 }))
    .get(ANALYTICS, paged([], { total: 0, limit: 5 }));

/**
 * Each tile's body is a region named by its own heading, so three tables on one
 * page are each identifiable without a screen-reader user reading into them.
 */
const tile = async (name: string): Promise<HTMLElement> => screen.findByRole("region", { name });

describe("the figures", () => {
  it("shows the backend's own unfiltered total, not the sum of the statuses", async () => {
    const stub = workingStub();

    renderWithProviders(<OverviewWorkspace />, { stub });

    const applications = await tile("Applications");

    // 1 + 5 + 2 + 1 = 9 here by coincidence of the fixture; what matters is
    // that the headline came from the unfiltered request.
    await waitFor(() => {
      expect(within(applications).getByText("9")).toBeInTheDocument();
    });
    expect(stub.callsTo("GET", INTEGRATIONS).some((call) => call.query.status === undefined && call.query.limit === "1")).toBe(
      true
    );
  });

  it("counts with limit=1, because every list DTO caps limit at a minimum of one", async () => {
    const stub = workingStub();

    renderWithProviders(<OverviewWorkspace />, { stub });
    await tile("Applications");

    await waitFor(() => {
      expect(stub.callsTo("GET", ROLES)[0]?.query).toMatchObject({ limit: "1" });
    });
    expect(stub.callsTo("GET", NOTIFICATIONS)[0]?.query).toMatchObject({ limit: "1" });
  });

  it("asks for five rows on each 'recent' listing", async () => {
    const stub = workingStub();

    renderWithProviders(<OverviewWorkspace />, { stub });
    await tile("Recent activity");

    await waitFor(() => {
      expect(stub.callsTo("GET", ACTIVITY_LOGS)[0]?.query).toMatchObject({ limit: "5" });
    });
    expect(stub.callsTo("GET", REPORTS)[0]?.query).toMatchObject({ limit: "5" });
    expect(stub.callsTo("GET", ANALYTICS)[0]?.query).toMatchObject({ limit: "5" });
  });

  it("sends no date window on any tile — all-time is what this page shows", async () => {
    const stub = workingStub();

    renderWithProviders(<OverviewWorkspace />, { stub });
    await tile("Recent activity");

    await waitFor(() => {
      expect(stub.callsTo("GET", ACTIVITY_LOGS)).not.toHaveLength(0);
    });
    for (const call of stub.calls) {
      expect(call.query).not.toHaveProperty("from");
      expect(call.query).not.toHaveProperty("to");
    }
  });

  it("shows the server-computed unread count", async () => {
    const stub = workingStub();

    renderWithProviders(<OverviewWorkspace />, { stub });

    const notifications = await tile("Notifications");

    await waitFor(() => {
      expect(within(notifications).getByText("4")).toBeInTheDocument();
    });
  });

  it("issues no request this page does not need, and never polls", async () => {
    const stub = workingStub();

    renderWithProviders(<OverviewWorkspace />, { stub });
    await tile("Latest analytics");

    await waitFor(() => {
      expect(stub.callsTo("GET", ANALYTICS)).toHaveLength(1);
    });

    // Five application counts, one shared name lookup, and one each for the
    // other five tiles: eleven GETs on a cold load, and no timer behind them.
    await waitFor(() => {
      expect(stub.calls).toHaveLength(11);
    });
    expect(stub.calls.every((call) => call.method === "GET")).toBe(true);
  });
});

describe("tiles fail independently", () => {
  it("replaces one refused tile with the permission it needs and leaves the rest alone", async () => {
    // An Employee holds notification:view and none of the other reads here.
    const stub = workingStub().get(ACTIVITY_LOGS, forbidden());

    renderWithProviders(<OverviewWorkspace />, { stub });

    const activity = await tile("Recent activity");

    expect(await within(activity).findByText(/activity-log:view/)).toBeInTheDocument();

    // The neighbouring tile is untouched.
    const notifications = await tile("Notifications");

    await waitFor(() => {
      expect(within(notifications).getByText("4")).toBeInTheDocument();
    });
  });

  it("still links to the section it could not read — navigation is never gated here", async () => {
    const stub = workingStub().get(ACTIVITY_LOGS, forbidden());

    renderWithProviders(<OverviewWorkspace />, { stub });
    await tile("Recent activity");

    expect(await screen.findByRole("link", { name: "Open activity logs" })).toHaveAttribute(
      "href",
      "/activity-logs"
    );
  });

  it("keeps the applications tile open when one of its five counts fails for a non-403 reason", async () => {
    const stub = workingStub().get(INTEGRATIONS, (call) => {
      if (call.query.status === "FAILED") {
        return fails(500, "INTERNAL_SERVER_ERROR", "Something went wrong.");
      }

      return applicationCounts({ total: 9, PENDING: 1, ACTIVE: 5, INACTIVE: 2 })(call);
    });

    renderWithProviders(<OverviewWorkspace />, { stub });

    const applications = await tile("Applications");

    // The figures that arrived are shown; the one that did not reads "—",
    // which is not a zero.
    await waitFor(() => {
      expect(within(applications).getByText("5")).toBeInTheDocument();
    });
    expect(within(applications).getByText("—")).toBeInTheDocument();
    expect(within(applications).queryByText("Something went wrong.")).not.toBeInTheDocument();
  });

  it("replaces the tile when a 403 lands on any one of its queries", async () => {
    // The five counts share `integration:view`: if one was refused, none of the
    // others carries a number the reader could read as complete.
    const stub = workingStub().get(INTEGRATIONS, (call) =>
      call.query.status === "ACTIVE" ? forbidden() : applicationCounts({ total: 9 })(call)
    );

    renderWithProviders(<OverviewWorkspace />, { stub });

    const applications = await tile("Applications");

    expect(await within(applications).findByText(/integration:view/)).toBeInTheDocument();
    expect(within(applications).queryByText("9")).not.toBeInTheDocument();
  });

  it("replaces the tile only when every query behind it failed", async () => {
    const stub = workingStub().get(INTEGRATIONS, () =>
      fails(503, "INTERNAL_SERVER_ERROR", "Backend unavailable.")
    );

    renderWithProviders(<OverviewWorkspace />, { stub });

    const applications = await tile("Applications");

    expect(await within(applications).findByText("Backend unavailable.")).toBeInTheDocument();
  });

  it("reports a non-403 failure with the backend's message rather than a permission", async () => {
    const stub = workingStub().get(NOTIFICATIONS, fails(429, "RATE_LIMITED", "Too many requests."));

    renderWithProviders(<OverviewWorkspace />, { stub });

    const notifications = await tile("Notifications");

    expect(await within(notifications).findByText("Too many requests.")).toBeInTheDocument();
    expect(within(notifications).queryByText(/notification:view/)).not.toBeInTheDocument();
  });
});

describe("resolving application names", () => {
  it("falls back to the raw id rather than gating a row on a name", async () => {
    const stub = workingStub()
      .get(INTEGRATIONS, (call) =>
        call.query.limit === "100" ? forbidden() : applicationCounts({ total: 1 })(call)
      )
      .get(
        ANALYTICS,
        paged(
          [
            {
              analyticsId: "an_1",
              companyId: "co_1",
              applicationId: "app_unresolvable",
              date: "2026-01-01",
              metrics: [],
              aiSummary: "",
              status: "READY",
              createdAt: "2026-01-01T00:00:00.000Z",
              updatedAt: "2026-01-01T00:00:00.000Z"
            }
          ],
          { total: 1, limit: 5 }
        )
      );

    renderWithProviders(<OverviewWorkspace />, { stub });

    const analytics = await tile("Latest analytics");

    // The name lookup is best-effort and gated on a permission the reader of
    // this tile need not hold.
    expect(await within(analytics).findByText("app_unresolvable")).toBeInTheDocument();
  });
});

describe("the page frame", () => {
  it("names each tile body as a region, so three tables on one page are identifiable", async () => {
    const stub = workingStub();

    renderWithProviders(<OverviewWorkspace />, { stub });

    for (const name of [
      "Applications",
      "Notifications",
      "Access control",
      "Recent activity",
      "Recent reports",
      "Latest analytics"
    ]) {
      expect(await tile(name)).toBeInTheDocument();
    }
  });
});

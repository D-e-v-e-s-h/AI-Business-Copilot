import { describe, expect, it } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ActivityLog } from "@copilot/types";

import { createApiStub, fails, forbidden, paged } from "../../test/api-stub";
import { renderWithProviders } from "../../test/harness";
import { ActivityLogsWorkspace } from "./activity-logs-workspace";

/**
 * Activity Logs - the one section that applies its filters on **submit** rather
 * than on change, because `userId` is a free-text field and filtering per
 * keystroke would fire a request per character against a paginated
 * administrative read.
 *
 * Milestone 50's review caught a refused date range leaving `aria-invalid` on
 * two inputs the reader had already corrected, which is the second thing this
 * file pins.
 */

const PATH = "/api/activity-logs";

const log = (index: number, overrides: Partial<ActivityLog> = {}): ActivityLog => ({
  activityLogId: `log_${index}`,
  companyId: "co_1",
  userId: `usr_00${index}`,
  action: "CREATE",
  resource: "INTEGRATION",
  resourceId: `app_${index}`,
  status: "SUCCESS",
  metadata: {},
  createdAt: "2026-01-01T00:00:00.000Z",
  ...overrides
});

const listOf = (count: number): ActivityLog[] =>
  Array.from({ length: count }, (_unused, index) => log(index + 1));

const workingStub = () => createApiStub().get(PATH, () => paged(listOf(3), { total: 3 }));

describe("applying filters", () => {
  it("sends nothing but page and limit when nothing is filtered", async () => {
    const stub = workingStub();

    renderWithProviders(<ActivityLogsWorkspace />, { stub });
    await screen.findByText("app_1");

    expect(stub.callsTo("GET", PATH)[0]?.query).toEqual({ page: "1", limit: "20" });
  });

  it("does not fire a request per keystroke — filters apply on submit", async () => {
    const stub = workingStub();

    renderWithProviders(<ActivityLogsWorkspace />, { stub });
    await screen.findByText("app_1");

    await userEvent.type(screen.getByLabelText(/User ID/), "usr_001");

    // Seven characters typed, still one request: the initial listing.
    expect(stub.callsTo("GET", PATH)).toHaveLength(1);

    await userEvent.click(screen.getByRole("button", { name: "Apply filters" }));

    await waitFor(() => {
      expect(stub.callsTo("GET", PATH)).toHaveLength(2);
    });
    expect(stub.callsTo("GET", PATH)[1]?.query).toMatchObject({ userId: "usr_001" });
  });

  it("applies from any field on Enter, since all five share one form", async () => {
    const stub = workingStub();

    renderWithProviders(<ActivityLogsWorkspace />, { stub });
    await screen.findByText("app_1");

    await userEvent.type(screen.getByLabelText(/User ID/), "usr_002{Enter}");

    await waitFor(() => {
      expect(stub.callsTo("GET", PATH).at(-1)?.query).toMatchObject({ userId: "usr_002" });
    });
  });

  it("omits an unset filter entirely rather than sending it empty", async () => {
    const stub = workingStub();

    renderWithProviders(<ActivityLogsWorkspace />, { stub });
    await screen.findByText("app_1");

    await userEvent.selectOptions(screen.getByLabelText(/Action/), "GENERATE");
    await userEvent.click(screen.getByRole("button", { name: "Apply filters" }));

    await waitFor(() => {
      expect(stub.callsTo("GET", PATH).at(-1)?.query).toEqual({ action: "GENERATE", page: "1", limit: "20" });
    });
  });

  it("never sends a companyId — the backend applies it from the verified token", async () => {
    const stub = workingStub();

    renderWithProviders(<ActivityLogsWorkspace />, { stub });
    await screen.findByText("app_1");

    await userEvent.type(screen.getByLabelText(/User ID/), "usr_001{Enter}");

    await waitFor(() => {
      expect(stub.callsTo("GET", PATH)).toHaveLength(2);
    });
    for (const call of stub.callsTo("GET", PATH)) {
      expect(call.query).not.toHaveProperty("companyId");
    }
  });

  it("clears back to the unfiltered listing", async () => {
    const stub = workingStub();

    renderWithProviders(<ActivityLogsWorkspace />, { stub });
    await screen.findByText("app_1");

    await userEvent.type(screen.getByLabelText(/User ID/), "usr_001{Enter}");
    await waitFor(() => {
      expect(stub.callsTo("GET", PATH)).toHaveLength(2);
    });

    await userEvent.click(screen.getByRole("button", { name: "Clear filters" }));

    await waitFor(() => {
      expect(stub.callsTo("GET", PATH).at(-1)?.query).toEqual({ page: "1", limit: "20" });
    });
  });
});

describe("an inverted date range", () => {
  const fillRange = async (from: string, to: string): Promise<void> => {
    await userEvent.type(screen.getByLabelText("From"), from);
    await userEvent.type(screen.getByLabelText("To"), to);
  };

  it("is refused on the fields, and nothing is sent", async () => {
    const stub = workingStub();

    renderWithProviders(<ActivityLogsWorkspace />, { stub });
    await screen.findByText("app_1");

    await fillRange("2026-03-02", "2026-03-01");
    await userEvent.click(screen.getByRole("button", { name: "Apply filters" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("From must be the same day as To or earlier.");
    // The refused range never became a query key.
    expect(stub.callsTo("GET", PATH)).toHaveLength(1);
    expect(screen.getByLabelText("From")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByLabelText("To")).toHaveAttribute("aria-invalid", "true");
  });

  it("stops claiming the fields are invalid as soon as the reader fixes them", async () => {
    // Milestone 50's defect: the message cleared on the next submit, so a
    // screen reader was told something untrue about two corrected inputs.
    const stub = workingStub();

    renderWithProviders(<ActivityLogsWorkspace />, { stub });
    await screen.findByText("app_1");

    await fillRange("2026-03-02", "2026-03-01");
    await userEvent.click(screen.getByRole("button", { name: "Apply filters" }));
    await screen.findByRole("alert");

    await userEvent.clear(screen.getByLabelText("To"));
    await userEvent.type(screen.getByLabelText("To"), "2026-03-03");

    await waitFor(() => {
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    });
    expect(screen.getByLabelText("From")).toHaveAttribute("aria-invalid", "false");
    expect(screen.getByLabelText("To")).toHaveAttribute("aria-invalid", "false");
  });

  it("still surfaces the backend's own 400 — the client check does not replace it", async () => {
    const stub = createApiStub().get(PATH, (call) =>
      call.query.from === undefined
        ? paged(listOf(1), { total: 1 })
        : fails(400, "VALIDATION_ERROR", "from must be on or before to.", { "query.from": "from must be on or before to." })
    );

    renderWithProviders(<ActivityLogsWorkspace />, { stub });
    await screen.findByText("app_1");

    // A valid-looking range as far as the client is concerned; the backend
    // refuses it anyway, and that answer decides.
    await userEvent.type(screen.getByLabelText("From"), "2026-03-01");
    await userEvent.click(screen.getByRole("button", { name: "Apply filters" }));

    expect(await screen.findByText("Could not load activity logs")).toBeInTheDocument();
    expect(screen.getByText("from must be on or before to.")).toBeInTheDocument();
  });
});

describe("what the page says about itself", () => {
  it("describes the count only once the rows are the ones it counted", async () => {
    const stub = workingStub();

    renderWithProviders(<ActivityLogsWorkspace />, { stub });

    expect(await screen.findByText("3 matching logs.")).toBeInTheDocument();
  });

  it("explains an unfiltered empty listing, and blames the filters for a filtered one", async () => {
    const stub = createApiStub().get(PATH, paged([], { total: 0 }));

    renderWithProviders(<ActivityLogsWorkspace />, { stub });
    expect(await screen.findByText(/No activity has been recorded/)).toBeInTheDocument();

    await userEvent.selectOptions(screen.getByLabelText(/Action/), "CREATE");
    await userEvent.click(screen.getByRole("button", { name: "Apply filters" }));

    expect(await screen.findByText("No activity matches these filters.")).toBeInTheDocument();
  });

  it("offers no sortable header, because the backend takes no ordering parameter", async () => {
    const stub = workingStub();

    renderWithProviders(<ActivityLogsWorkspace />, { stub });
    await screen.findByText("app_1");

    for (const header of screen.getAllByRole("columnheader")) {
      expect(within(header).queryByRole("button")).toBeNull();
    }
  });
});

describe("failures", () => {
  it("answers a 403 with an access panel naming activity-log:view", async () => {
    const stub = createApiStub().get(PATH, forbidden());

    renderWithProviders(<ActivityLogsWorkspace />, { stub });

    expect(await screen.findByText("Your role does not include activity-log:view")).toBeInTheDocument();
    expect(screen.queryByText("Could not load activity logs")).not.toBeInTheDocument();
  });

  it("reports anything else with the message that came back", async () => {
    const stub = createApiStub().get(PATH, fails(429, "RATE_LIMITED", "Too many requests."));

    renderWithProviders(<ActivityLogsWorkspace />, { stub });

    expect(await screen.findByText("Could not load activity logs")).toBeInTheDocument();
    expect(screen.getByText("Too many requests.")).toBeInTheDocument();
  });
});

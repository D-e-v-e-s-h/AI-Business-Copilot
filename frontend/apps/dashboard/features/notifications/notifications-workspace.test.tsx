import { describe, expect, it } from "vitest";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Notification } from "@copilot/types";

import { createApiStub, fails, forbidden, paged, type StubResponse } from "../../test/api-stub";
import { renderWithProviders } from "../../test/harness";
import { NotificationsWorkspace } from "./notifications-workspace";

/**
 * The Notifications section's behaviour, aimed at what Milestone 49's review
 * actually caught: a pager that read the page number out of placeholder data,
 * a "Delete all" gated on the filtered total, and a step-back after a delete
 * that ran as an effect.
 */

const PATH = "/api/notifications";

const notification = (index: number, overrides: Partial<Notification> = {}): Notification => ({
  notificationId: `n${index}`,
  type: "SUCCESS",
  message: `Notification ${index}`,
  isRead: false,
  redirectPath: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  ...overrides
});

const rows = (count: number, offset = 0): Notification[] =>
  Array.from({ length: count }, (_unused, index) => notification(offset + index + 1));

describe("filters", () => {
  it("sends no isRead parameter for 'all' — the DTO is strict and rejects an empty one", async () => {
    const stub = createApiStub().get(PATH, () => paged(rows(2), { total: 2 }, { unreadCount: 2 }));

    renderWithProviders(<NotificationsWorkspace />, { stub });
    await screen.findByText("Notification 1");

    expect(stub.callsTo("GET", PATH)[0]?.query).toEqual({ page: "1", limit: "20" });
  });

  it("sends isRead=false for 'unread', so false survives as a real filter", async () => {
    const stub = createApiStub().get(PATH, () => paged(rows(1), { total: 1 }, { unreadCount: 1 }));

    renderWithProviders(<NotificationsWorkspace />, { stub });
    await screen.findByText("Notification 1");

    await userEvent.selectOptions(screen.getByLabelText(/Show/), "unread");

    await waitFor(() => {
      expect(stub.callsTo("GET", PATH).at(-1)?.query).toMatchObject({ isRead: "false" });
    });
  });

  it("sends isRead=true for 'read'", async () => {
    const stub = createApiStub().get(PATH, () => paged(rows(1), { total: 1 }, { unreadCount: 0 }));

    renderWithProviders(<NotificationsWorkspace />, { stub });
    await screen.findByText("Notification 1");

    await userEvent.selectOptions(screen.getByLabelText(/Show/), "read");

    await waitFor(() => {
      expect(stub.callsTo("GET", PATH).at(-1)?.query).toMatchObject({ isRead: "true" });
    });
  });

  it("re-pages from the start when the filter changes", async () => {
    const stub = createApiStub().get(PATH, () => paged(rows(20), { total: 60, limit: 20 }, { unreadCount: 3 }));

    renderWithProviders(<NotificationsWorkspace />, { stub });
    await screen.findByText("Notification 1");

    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    await waitFor(() => {
      expect(stub.callsTo("GET", PATH).at(-1)?.query).toMatchObject({ page: "2" });
    });

    await userEvent.selectOptions(screen.getByLabelText(/Show/), "unread");

    await waitFor(() => {
      expect(stub.callsTo("GET", PATH).at(-1)?.query).toMatchObject({ page: "1", isRead: "false" });
    });
  });

  it("never sends a userId or companyId — ownership is the backend's, from the token", async () => {
    const stub = createApiStub().get(PATH, () => paged(rows(1), { total: 1 }, { unreadCount: 0 }));

    renderWithProviders(<NotificationsWorkspace />, { stub });
    await screen.findByText("Notification 1");

    for (const call of stub.callsTo("GET", PATH)) {
      expect(call.query).not.toHaveProperty("userId");
      expect(call.query).not.toHaveProperty("companyId");
    }
  });
});

describe("pagination", () => {
  it("shows the page the reader asked for while that page is still loading", async () => {
    // The Milestone 49 defect: `pagination` on screen is still the *previous*
    // answer during the fetch, so a pager reading `pagination.page` says
    // "Page 1 of 3" after Next has already been pressed.
    let releasePageTwo: (response: StubResponse) => void = () => undefined;
    const pageTwo = new Promise<StubResponse>((resolve) => {
      releasePageTwo = resolve;
    });

    const stub = createApiStub().get(PATH, (call) =>
      call.query.page === "2" ? pageTwo : paged(rows(20), { total: 60, limit: 20 }, { unreadCount: 0 })
    );

    renderWithProviders(<NotificationsWorkspace />, { stub });
    await screen.findByText("Notification 1");
    expect(screen.getByText(/Page 1 of 3/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Next" }));

    // Page 1's rows are still on screen (placeholderData), but the pager
    // reports where the reader actually is.
    await screen.findByText(/Page 2 of 3/);
    expect(screen.getByText("Notification 1")).toBeInTheDocument();

    await act(async () => {
      releasePageTwo(paged(rows(20, 20), { page: 2, total: 60, limit: 20 }, { unreadCount: 0 }));
      await pageTwo;
    });

    expect(await screen.findByText("Notification 21")).toBeInTheDocument();
    expect(screen.getByText(/Page 2 of 3/)).toBeInTheDocument();
  });

  it("clamps back to the last surviving page when the collection shrinks underneath the reader", async () => {
    let total = 60;
    const stub = createApiStub().get(PATH, (call) => {
      const page = Number(call.query.page ?? "1");

      return paged(rows(Math.min(20, total)), { page, total, limit: 20 }, { unreadCount: 0 });
    });

    const { queryClient } = renderWithProviders(<NotificationsWorkspace />, { stub });
    await screen.findByText("Notification 1");

    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(await screen.findByText(/Page 3 of 3/)).toBeInTheDocument();

    // Somebody clears most of the collection; one page is left.
    total = 5;
    await act(async () => {
      await queryClient.invalidateQueries();
    });

    // Never "Page 3 of 1": the clamp runs during render, not after paint.
    expect(await screen.findByText(/Page 1 of 1/)).toBeInTheDocument();
    await waitFor(() => {
      expect(stub.callsTo("GET", PATH).at(-1)?.query).toMatchObject({ page: "1" });
    });
  });

  it("hides the pager entirely when the filtered listing is empty", async () => {
    const stub = createApiStub().get(PATH, () => paged([], { total: 0 }, { unreadCount: 0 }));

    renderWithProviders(<NotificationsWorkspace />, { stub });
    await screen.findByText(/No notifications yet/);

    expect(screen.queryByRole("button", { name: "Next" })).not.toBeInTheDocument();
  });
});

describe("the two collection-wide actions", () => {
  it("disables 'Delete all' only where emptiness is provable — the unfiltered listing", async () => {
    const stub = createApiStub().get(PATH, () => paged([], { total: 0 }, { unreadCount: 0 }));

    renderWithProviders(<NotificationsWorkspace />, { stub });
    await screen.findByText(/No notifications yet/);

    expect(screen.getByRole("button", { name: "Delete all" })).toBeDisabled();
  });

  it("keeps 'Delete all' available over an empty *filtered* page", async () => {
    // A reader filtered to "unread" with none unread must still be able to
    // clear the read notifications they can see by switching back.
    const stub = createApiStub().get(PATH, (call) =>
      call.query.isRead === "false"
        ? paged([], { total: 0 }, { unreadCount: 0 })
        : paged(rows(3), { total: 3 }, { unreadCount: 0 })
    );

    renderWithProviders(<NotificationsWorkspace />, { stub });
    await screen.findByText("Notification 1");

    await userEvent.selectOptions(screen.getByLabelText(/Show/), "unread");
    await screen.findByText("Nothing unread.");

    expect(screen.getByRole("button", { name: "Delete all" })).toBeEnabled();
  });

  it("gates 'Mark all read' on the collection-wide unread count, not the page", async () => {
    const stub = createApiStub().get(PATH, () => paged(rows(2, 0).map((row) => ({ ...row, isRead: true })), { total: 2 }, { unreadCount: 3 }));

    renderWithProviders(<NotificationsWorkspace />, { stub });
    await screen.findByText("Notification 1");

    // Every row on screen is read, and the button is still enabled: three
    // unread exist elsewhere in the collection.
    expect(screen.getByRole("button", { name: "Mark all read" })).toBeEnabled();
    expect(screen.getByText("3 unread")).toBeInTheDocument();
  });

  it("says in the dialog that it acts on the whole collection, not the filter", async () => {
    const stub = createApiStub().get(PATH, () => paged(rows(2), { total: 2 }, { unreadCount: 2 }));

    renderWithProviders(<NotificationsWorkspace />, { stub });
    await screen.findByText("Notification 1");

    await userEvent.click(screen.getByRole("button", { name: "Delete all" }));

    const dialog = await screen.findByRole("dialog");

    expect(within(dialog).getByText(/every notification you own/)).toBeInTheDocument();
    expect(within(dialog).getByText(/cannot be undone/)).toBeInTheDocument();
  });
});

describe("failures", () => {
  it("answers a 403 with an access panel naming notification:view", async () => {
    const stub = createApiStub().get(PATH, forbidden());

    renderWithProviders(<NotificationsWorkspace />, { stub });

    expect(await screen.findByText(/does not include notification:view/)).toBeInTheDocument();
    // Not an error card, because nothing is broken and there is nothing to retry.
    expect(screen.queryByText("Could not load notifications")).not.toBeInTheDocument();
  });

  it("reports any other failure with the message the backend sent", async () => {
    const stub = createApiStub().get(PATH, fails(429, "RATE_LIMITED", "Too many requests. Retry in 41 seconds."));

    renderWithProviders(<NotificationsWorkspace />, { stub });

    expect(await screen.findByText("Could not load notifications")).toBeInTheDocument();
    expect(screen.getByText("Too many requests. Retry in 41 seconds.")).toBeInTheDocument();
    expect(screen.queryByText(/does not include notification:view/)).not.toBeInTheDocument();
  });
});

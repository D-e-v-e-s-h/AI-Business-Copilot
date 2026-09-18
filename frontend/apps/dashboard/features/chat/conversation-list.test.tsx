import { describe, expect, it } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { createApiStub, paged, type StubResponse } from "../../test/api-stub";
import { aConversation, aMessage, anApplication } from "../../test/fixtures";
import { renderWithProviders } from "../../test/harness";
import { ChatWorkspace } from "./chat-workspace";

/**
 * The conversation list's pager (Milestone 55).
 *
 * `useConversations` keeps the previous response on screen through
 * `placeholderData` while the next page loads. The pager used to render
 * `pagination.page` from that response, which is the page the reader has already
 * left — the same defect Milestone 49 fixed in Notifications and Milestone 54
 * fixed in Applications and Reports. M54 recorded this list as unaffected because
 * it derives its own page during render; that is true of the *query* and was not
 * true of the pager, which is what these tests pin.
 *
 * Driven through `ChatWorkspace` rather than by mounting `ConversationList`
 * directly, matching `conversation-actions.test.tsx`: the list only renders once
 * an application is selected.
 */

const APPLICATIONS = "/api/integrations";
const CONVERSATIONS = "/api/chat/conversations";
const MESSAGES = "/api/chat/conversations/conv_1/messages";

/** Three pages of one conversation each, so every page boundary is reachable. */
const TOTAL = 3;
const PAGE_SIZE = 20;

const conversationOnPage = (page: number) =>
  aConversation({
    conversationId: `conv_${page}`,
    title: `Conversation on page ${page}`
  });

/**
 * A listing that answers according to the `page` it was asked for, and can be
 * held open so a test can assert what the pager shows *while* the next page is
 * still in flight — the frame the defect lived in.
 */
const listing = (hold?: { promise: Promise<void>; forPage: number }) => {
  return async (call: { query: Record<string, string> }): Promise<StubResponse> => {
    const page = Number(call.query.page ?? "1");

    if (hold !== undefined && page === hold.forPage) {
      await hold.promise;
    }

    return paged([conversationOnPage(page)], { page, limit: PAGE_SIZE, total: TOTAL, totalPages: TOTAL });
  };
};

const baseStub = (conversations: ReturnType<typeof listing>) =>
  createApiStub()
    .get(APPLICATIONS, () => paged([anApplication({ integrationId: "app_1", applicationName: "Shop" })], { total: 1 }))
    .get(CONVERSATIONS, conversations)
    .get(MESSAGES, () => paged([aMessage()], { total: 1 }));

const selectApplication = async (): Promise<void> => {
  await screen.findByRole("option", { name: "Shop (ACTIVE)" });
  await userEvent.selectOptions(screen.getByLabelText("Application"), "app_1");
};

const next = (): HTMLElement => screen.getByRole("button", { name: "Next" });
const previous = (): HTMLElement => screen.getByRole("button", { name: "Previous" });

/**
 * The list's own "page / totalPages" label.
 *
 * Anchored to the row holding Previous and Next rather than queried by its text
 * shape: the message composer renders a character counter in the same
 * `"<n> / <n>"` form, so a text query matches both. "Earlier"/"Later" are the
 * transcript's pager, which is why Previous and Next are unambiguous.
 */
const pager = (): HTMLElement => {
  const row = next().parentElement;

  if (row === null) {
    throw new Error("The Next button has no containing row.");
  }

  return within(row).getByText(/^\d+ \/ \d+$/);
};

describe("the pager reports the page the reader asked for", () => {
  it("starts on page 1 of the reported total", async () => {
    renderWithProviders(<ChatWorkspace />, { stub: baseStub(listing()) });
    await selectApplication();

    expect(await screen.findByText("Conversation on page 1")).toBeInTheDocument();
    expect(pager()).toHaveTextContent("1 / 3");
  });

  it("advances the label as pages are requested", async () => {
    renderWithProviders(<ChatWorkspace />, { stub: baseStub(listing()) });
    await selectApplication();

    await screen.findByText("Conversation on page 1");

    await userEvent.click(next());

    expect(await screen.findByText("Conversation on page 2")).toBeInTheDocument();
    expect(pager()).toHaveTextContent("2 / 3");

    await userEvent.click(next());

    expect(await screen.findByText("Conversation on page 3")).toBeInTheDocument();
    expect(pager()).toHaveTextContent("3 / 3");
  });

  /**
   * **The regression.** While page 2 is in flight, `placeholderData` still holds
   * page 1's response — so a pager reading `pagination.page` says "1 / 3" for a
   * reader who has already pressed Next. The label must be the requested page
   * from the moment it is requested.
   */
  it("shows the requested page while that page is still loading", async () => {
    let release: (() => void) | undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });

    renderWithProviders(<ChatWorkspace />, { stub: baseStub(listing({ promise: held, forPage: 2 })) });
    await selectApplication();

    await screen.findByText("Conversation on page 1");

    await userEvent.click(next());

    // Page 1's rows are still on screen - that is what placeholderData is for -
    // but the pager must already say 2.
    expect(screen.getByText("Conversation on page 1")).toBeInTheDocument();
    expect(pager()).toHaveTextContent("2 / 3");

    release?.();

    expect(await screen.findByText("Conversation on page 2")).toBeInTheDocument();
    expect(pager()).toHaveTextContent("2 / 3");
  });
});

describe("enablement follows the requested page", () => {
  it("disables Previous on the first page and Next on the last", async () => {
    renderWithProviders(<ChatWorkspace />, { stub: baseStub(listing()) });
    await selectApplication();

    await screen.findByText("Conversation on page 1");

    expect(previous()).toBeDisabled();
    expect(next()).toBeEnabled();

    await userEvent.click(next());
    await screen.findByText("Conversation on page 2");
    await userEvent.click(next());
    await screen.findByText("Conversation on page 3");

    expect(next()).toBeDisabled();
    expect(previous()).toBeEnabled();
  });

  it("returns to the previous page from the requested page, not the response's", async () => {
    renderWithProviders(<ChatWorkspace />, { stub: baseStub(listing()) });
    await selectApplication();

    await screen.findByText("Conversation on page 1");

    await userEvent.click(next());
    await screen.findByText("Conversation on page 2");

    await userEvent.click(previous());

    expect(await screen.findByText("Conversation on page 1")).toBeInTheDocument();
    expect(pager()).toHaveTextContent("1 / 3");
  });
});

describe("navigation cannot outrun the responses", () => {
  /**
   * The pager disables both controls while `isFetching`, so a second press
   * cannot land before the first response arrives — which is what makes the
   * "two presses, one page" failure the other pagers were vulnerable to
   * unreachable here through the UI.
   *
   * Worth pinning rather than assuming: the guard is `isFetching` in the
   * `disabled` expression, and it is one edit away from being dropped. Were it
   * dropped, reading the target page from the requested `page` rather than from
   * `pagination.page` is what would keep each press worth exactly one page — so
   * the two rules back each other up and this test covers the seam.
   */
  it("disables both controls while the requested page is loading", async () => {
    let release: (() => void) | undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });

    const stub = baseStub(listing({ promise: held, forPage: 2 }));

    renderWithProviders(<ChatWorkspace />, { stub });
    await selectApplication();

    await screen.findByText("Conversation on page 1");

    await userEvent.click(next());

    // Requested page 2, still showing page 1's rows, and neither control can be
    // pressed again until the response lands.
    expect(pager()).toHaveTextContent("2 / 3");
    expect(next()).toBeDisabled();
    expect(previous()).toBeDisabled();

    // A press now is a no-op rather than a second request.
    await userEvent.click(next());

    expect(stub.callsTo("GET", CONVERSATIONS).map((call) => call.query.page)).toEqual(["1", "2"]);

    release?.();

    expect(await screen.findByText("Conversation on page 2")).toBeInTheDocument();
    expect(next()).toBeEnabled();
  });

  it("requests each page exactly once across a there-and-back journey", async () => {
    const stub = baseStub(listing());

    renderWithProviders(<ChatWorkspace />, { stub });
    await selectApplication();

    await screen.findByText("Conversation on page 1");

    await userEvent.click(next());
    await screen.findByText("Conversation on page 2");
    await userEvent.click(previous());
    await screen.findByText("Conversation on page 1");

    await waitFor(() => {
      expect(stub.callsTo("GET", CONVERSATIONS).map((call) => call.query.page)).toEqual(["1", "2", "1"]);
    });
  });
});

describe("switching application", () => {
  /**
   * The behaviour the list already had and must keep: the page is stored with
   * the application it belongs to and read back only while the two match, so a
   * different application starts at page 1 during the same render rather than
   * requesting page 3 of a list that may have one page.
   */
  it("returns to page 1 without first requesting the old page of the new application", async () => {
    const stub = createApiStub()
      .get(APPLICATIONS, () =>
        paged(
          [
            anApplication({ integrationId: "app_1", applicationName: "Shop" }),
            anApplication({ integrationId: "app_2", applicationName: "CRM" })
          ],
          { total: 2 }
        )
      )
      .get(CONVERSATIONS, listing())
      .get(MESSAGES, () => paged([aMessage()], { total: 1 }));

    renderWithProviders(<ChatWorkspace />, { stub });
    await selectApplication();

    await screen.findByText("Conversation on page 1");
    await userEvent.click(next());
    await screen.findByText("Conversation on page 2");

    await userEvent.selectOptions(screen.getByLabelText("Application"), "app_2");

    await waitFor(() => {
      const calls = stub.callsTo("GET", CONVERSATIONS);
      const forApp2 = calls.filter((call) => call.query.applicationId === "app_2");

      expect(forApp2).toHaveLength(1);
      expect(forApp2[0].query.page).toBe("1");
    });

    expect(pager()).toHaveTextContent("1 / 3");
  });
});

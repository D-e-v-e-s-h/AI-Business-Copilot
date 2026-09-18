import { describe, expect, it } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { createApiStub, fails, ok, paged } from "../../test/api-stub";
import { aConversation, aMessage, anApplication } from "../../test/fixtures";
import { renderWithProviders } from "../../test/harness";
import { ChatWorkspace } from "./chat-workspace";

/**
 * Rename, archive and delete — the three conversation mutations and, more to
 * the point, what each one invalidates.
 *
 * Driven through `ChatWorkspace` rather than by mounting `ConversationActions`
 * directly, because the actions only exist on the selected row and because the
 * thing worth asserting is what the reader sees afterwards: a renamed row, a
 * composer that has gone read-only, a selection that fell back to "new". A test
 * that mounted the buttons alone could assert none of that.
 */

const APPLICATIONS = "/api/integrations";
const CONVERSATIONS = "/api/chat/conversations";
const conversation = (id = "conv_1"): string => `${CONVERSATIONS}/${id}`;
const messagesOf = (id: string): string => `${conversation(id)}/messages`;

const baseStub = (status: "ACTIVE" | "ARCHIVED" = "ACTIVE") =>
  createApiStub()
    .get(APPLICATIONS, () => paged([anApplication({ integrationId: "app_1", applicationName: "Shop" })], { total: 1 }))
    .get(CONVERSATIONS, () => paged([aConversation({ status })], { total: 1 }))
    .get(messagesOf("conv_1"), () => paged([aMessage({ content: "A message" })], { total: 1 }));

/** Select the application, then the one conversation, so its actions render. */
const openConversation = async (): Promise<void> => {
  await screen.findByRole("option", { name: "Shop (ACTIVE)" });
  await userEvent.selectOptions(screen.getByLabelText("Application"), "app_1");
  await userEvent.click(await screen.findByText("Yesterday's orders"));
  await screen.findByText("A message");
};

/**
 * The open dialog, addressed by its accessible name.
 *
 * That name comes from `@copilot/ui`'s `Dialog` wiring its heading to the
 * dialog with `aria-labelledby`. Querying this way rather than by bare role is
 * deliberate: it is the assertion that the name exists at all, on every dialog
 * this section opens, and it fails if that relationship is ever dropped.
 */
const dialog = (name: string): HTMLElement => screen.getByRole("dialog", { name });

describe("rename", () => {
  it("opens seeded with the current title and sends the trimmed value", async () => {
    const stub = baseStub().patch(conversation(), () => ok(aConversation({ title: "Order questions" })));

    renderWithProviders(<ChatWorkspace />, { stub });
    await openConversation();

    await userEvent.click(screen.getByRole("button", { name: "Rename" }));

    const box = within(dialog("Rename conversation")).getByRole("textbox");
    expect(box).toHaveValue("Yesterday's orders");

    await userEvent.clear(box);
    await userEvent.type(box, "  Order questions  ");
    await userEvent.click(within(dialog("Rename conversation")).getByRole("button", { name: "Save" }));

    await waitFor(() => {
      expect(stub.callsTo("PATCH", conversation())[0]?.body).toEqual({ title: "Order questions" });
    });
  });

  it("refetches the listing, so the new title replaces the old one on screen", async () => {
    let title = "Yesterday's orders";
    const stub = createApiStub()
      .get(APPLICATIONS, () => paged([anApplication({ integrationId: "app_1", applicationName: "Shop" })], { total: 1 }))
      .get(CONVERSATIONS, () => paged([aConversation({ title })], { total: 1 }))
      .get(messagesOf("conv_1"), () => paged([aMessage({ content: "A message" })], { total: 1 }))
      .patch(conversation(), () => {
        title = "Order questions";

        return ok(aConversation({ title }));
      });

    renderWithProviders(<ChatWorkspace />, { stub });
    await openConversation();

    await userEvent.click(screen.getByRole("button", { name: "Rename" }));
    await userEvent.click(within(dialog("Rename conversation")).getByRole("button", { name: "Save" }));

    expect(await screen.findByText("Order questions")).toBeInTheDocument();
    expect(screen.queryByText("Yesterday's orders")).not.toBeInTheDocument();
  });

  it("closes on success and reports it", async () => {
    const stub = baseStub().patch(conversation(), () => ok(aConversation({ title: "Renamed" })));

    renderWithProviders(<ChatWorkspace />, { stub });
    await openConversation();

    await userEvent.click(screen.getByRole("button", { name: "Rename" }));
    await userEvent.click(within(dialog("Rename conversation")).getByRole("button", { name: "Save" }));

    expect(await screen.findByRole("status")).toHaveTextContent('Renamed to "Renamed".');
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Rename conversation" })).not.toBeInTheDocument();
    });
  });

  it("will not save a title that is only whitespace", async () => {
    const stub = baseStub().patch(conversation(), () => ok(aConversation()));

    renderWithProviders(<ChatWorkspace />, { stub });
    await openConversation();

    await userEvent.click(screen.getByRole("button", { name: "Rename" }));

    const panel = dialog("Rename conversation");

    await userEvent.clear(within(panel).getByRole("textbox"));
    await userEvent.type(within(panel).getByRole("textbox"), "   ");

    expect(within(panel).getByRole("button", { name: "Save" })).toBeDisabled();
    expect(stub.callsTo("PATCH", conversation())).toHaveLength(0);
  });

  it("stays open on failure, and reports the backend's own message with its request id", async () => {
    const stub = baseStub().patch(conversation(), () => fails(409, "CONFLICT", "That title is already in use."));

    renderWithProviders(<ChatWorkspace />, { stub });
    await openConversation();

    await userEvent.click(screen.getByRole("button", { name: "Rename" }));
    await userEvent.click(within(dialog("Rename conversation")).getByRole("button", { name: "Save" }));

    const toast = await screen.findByRole("alert");

    expect(toast).toHaveTextContent("That title is already in use.");
    expect(toast).toHaveTextContent(/Request id:/);
    // Still open, with the typed title intact, so it can be corrected.
    expect(screen.getByRole("dialog", { name: "Rename conversation" })).toBeInTheDocument();
  });
});

describe("archive", () => {
  it("archives through the dedicated route and stops the conversation being continued", async () => {
    const stub = baseStub().patch(`${conversation()}/archive`, () => ok(aConversation({ status: "ARCHIVED" })));

    renderWithProviders(<ChatWorkspace />, { stub });
    await openConversation();

    expect(screen.getByRole("textbox")).not.toBeDisabled();

    await userEvent.click(screen.getByRole("button", { name: "Archive" }));

    await waitFor(() => {
      expect(screen.getByText("This conversation is archived and cannot be continued.")).toBeInTheDocument();
    });
    expect(screen.getByRole("textbox")).toBeDisabled();
    expect(stub.callsTo("PATCH", `${conversation()}/archive`)).toHaveLength(1);
  });

  it("offers no Archive on an already-archived conversation, because there is no un-archive route", async () => {
    const stub = baseStub("ARCHIVED");

    renderWithProviders(<ChatWorkspace />, { stub });
    await openConversation();

    expect(screen.queryByRole("button", { name: "Archive" })).not.toBeInTheDocument();
    // The other two still apply to an archived conversation.
    expect(screen.getByRole("button", { name: "Rename" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Delete" })).toBeInTheDocument();
  });
});

describe("delete", () => {
  it("confirms first, naming the conversation, and sends nothing until confirmed", async () => {
    const stub = baseStub().del(conversation(), () => ok(null));

    renderWithProviders(<ChatWorkspace />, { stub });
    await openConversation();

    await userEvent.click(screen.getByRole("button", { name: "Delete" }));

    expect(dialog("Delete conversation?")).toHaveTextContent("Yesterday's orders");
    expect(stub.callsTo("DELETE", conversation())).toHaveLength(0);
  });

  it("drops the selection once deleted, rather than leaving a row that now 404s", async () => {
    let deleted = false;
    const stub = createApiStub()
      .get(APPLICATIONS, () => paged([anApplication({ integrationId: "app_1", applicationName: "Shop" })], { total: 1 }))
      .get(CONVERSATIONS, () => (deleted ? paged([], { total: 0 }) : paged([aConversation()], { total: 1 })))
      .get(messagesOf("conv_1"), () => paged([aMessage({ content: "A message" })], { total: 1 }))
      .del(conversation(), () => {
        deleted = true;

        return ok(null);
      });

    renderWithProviders(<ChatWorkspace />, { stub });
    await openConversation();

    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    await userEvent.click(within(dialog("Delete conversation?")).getByRole("button", { name: "Delete" }));

    // Soft delete: the backend sets DELETED and the row then 404s, so the
    // dashboard must not stay pointed at it.
    expect(await screen.findByText("Send a message to start a new conversation.")).toBeInTheDocument();
    expect(await screen.findByText("No conversations yet. Send a message to start one.")).toBeInTheDocument();
  });

  it("keeps the selection when the delete fails", async () => {
    const stub = baseStub().del(conversation(), () => fails(403, "FORBIDDEN", "Forbidden"));

    renderWithProviders(<ChatWorkspace />, { stub });
    await openConversation();

    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    await userEvent.click(within(dialog("Delete conversation?")).getByRole("button", { name: "Delete" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Your role does not permit sending messages in this application."
    );
    expect(screen.getByText("A message")).toBeInTheDocument();
  });
});

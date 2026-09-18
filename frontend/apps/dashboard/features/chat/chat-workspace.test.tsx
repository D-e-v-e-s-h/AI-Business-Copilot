import { describe, expect, it } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { createApiStub, fails, ok, paged, type StubResponse } from "../../test/api-stub";
import { aConversation, aMessage, anApplication } from "../../test/fixtures";
import { renderWithProviders } from "../../test/harness";
import { ChatWorkspace } from "./chat-workspace";

/**
 * Chat as a whole: selecting an application, selecting a conversation, and the
 * single rule the whole section is built on — **one turn is one request and one
 * answer**. There is no streaming, no WebSocket and no polling, and the tests
 * below are what would fail if any of those were introduced quietly.
 */

const APPLICATIONS = "/api/integrations";
const CONVERSATIONS = "/api/chat/conversations";
const messagesOf = (conversationId: string): string => `${CONVERSATIONS}/${conversationId}/messages`;
const sendTo = (applicationId: string): string => `/api/chat/applications/${applicationId}/messages`;

const applications = () =>
  paged([anApplication({ integrationId: "app_1", applicationName: "Shop" })], { total: 1 });

/** Every route the workspace can reach, so a test only overrides what it cares about. */
const chatStub = () =>
  createApiStub()
    .get(APPLICATIONS, applications)
    .get(CONVERSATIONS, () => paged([aConversation()], { total: 1 }))
    .get(messagesOf("conv_1"), () => paged([aMessage({ content: "Existing message" })], { total: 1 }));

const selectApplication = async (): Promise<void> => {
  await screen.findByRole("option", { name: "Shop (ACTIVE)" });
  await userEvent.selectOptions(screen.getByLabelText("Application"), "app_1");
};

const type = async (text: string): Promise<void> => {
  await userEvent.type(screen.getByRole("textbox"), text);
};

describe("one turn is one request", () => {
  it("sends exactly one request per turn and never polls for the answer", async () => {
    const stub = chatStub().post(sendTo("app_1"), () =>
      ok({ conversationId: "conv_1", messageId: "m2", message: "Forty-one orders." })
    );

    renderWithProviders(<ChatWorkspace />, { stub });
    await selectApplication();
    await type("How many orders?");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));

    await waitFor(() => {
      expect(stub.callsTo("POST", sendTo("app_1"))).toHaveLength(1);
    });

    // Nothing may arrive later. If a poll or a retry were introduced, the count
    // would grow after the turn had already settled.
    await new Promise((resolve) => {
      setTimeout(resolve, 50);
    });
    expect(stub.callsTo("POST", sendTo("app_1"))).toHaveLength(1);
  });

  it("omits conversationId entirely to start a new conversation", async () => {
    const stub = chatStub().post(sendTo("app_1"), () =>
      ok({ conversationId: "conv_new", messageId: "m1", message: "Hello." })
    );

    renderWithProviders(<ChatWorkspace />, { stub });
    await selectApplication();
    await type("First message");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));

    await waitFor(() => {
      expect(stub.callsTo("POST", sendTo("app_1"))).toHaveLength(1);
    });
    expect(stub.callsTo("POST", sendTo("app_1"))[0]?.body).toEqual({ message: "First message" });
  });

  it("adopts the conversation the backend created, so the next turn continues it", async () => {
    const stub = chatStub()
      .get(messagesOf("conv_new"), () => paged([aMessage({ content: "First message" })], { total: 1 }))
      .post(sendTo("app_1"), () => ok({ conversationId: "conv_new", messageId: "m1", message: "Hello." }));

    renderWithProviders(<ChatWorkspace />, { stub });
    await selectApplication();
    await type("First message");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));

    // The panel stops calling itself "New conversation" once there is one.
    expect(await screen.findByText("Conversation")).toBeInTheDocument();

    await type("Second message");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));

    await waitFor(() => {
      expect(stub.callsTo("POST", sendTo("app_1"))).toHaveLength(2);
    });
    expect(stub.callsTo("POST", sendTo("app_1"))[1]?.body).toEqual({
      message: "Second message",
      conversationId: "conv_new"
    });
  });

  it("refetches the transcript and the conversation list when a turn settles", async () => {
    const stub = chatStub().post(sendTo("app_1"), () =>
      ok({ conversationId: "conv_1", messageId: "m2", message: "Answer." })
    );

    renderWithProviders(<ChatWorkspace />, { stub });
    await selectApplication();
    await userEvent.click(await screen.findByText("Yesterday's orders"));
    await screen.findByText("Existing message");

    const conversationReads = stub.callsTo("GET", CONVERSATIONS).length;
    const transcriptReads = stub.callsTo("GET", messagesOf("conv_1")).length;

    await type("Another question");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));

    // A turn writes the user's message, the AI's reply and `lastMessageAt`, so
    // both are stale afterwards. This is the entire update mechanism.
    await waitFor(() => {
      expect(stub.callsTo("GET", messagesOf("conv_1")).length).toBeGreaterThan(transcriptReads);
    });
    await waitFor(() => {
      expect(stub.callsTo("GET", CONVERSATIONS).length).toBeGreaterThan(conversationReads);
    });
  });

  it("refetches after a *failed* turn too, because a failure still persists a FAILED message", async () => {
    const stub = chatStub().post(sendTo("app_1"), () =>
      fails(504, "GATEWAY_TIMEOUT", "The assistant took too long.")
    );

    renderWithProviders(<ChatWorkspace />, { stub });
    await selectApplication();
    await userEvent.click(await screen.findByText("Yesterday's orders"));
    await screen.findByText("Existing message");

    const transcriptReads = stub.callsTo("GET", messagesOf("conv_1")).length;

    await type("Question");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));

    await waitFor(() => {
      expect(stub.callsTo("GET", messagesOf("conv_1")).length).toBeGreaterThan(transcriptReads);
    });
  });
});

describe("the composer", () => {
  it("clears the box only once the turn has been accepted", async () => {
    let release: (response: StubResponse) => void = () => undefined;
    const answer = new Promise<StubResponse>((resolve) => {
      release = resolve;
    });

    const stub = chatStub().post(sendTo("app_1"), () => answer);

    renderWithProviders(<ChatWorkspace />, { stub });
    await selectApplication();
    await type("Still mine");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));

    // In flight: the text is still on screen, because nothing has been stored.
    expect(screen.getByRole("textbox")).toHaveValue("Still mine");

    release(ok({ conversationId: "conv_1", messageId: "m2", message: "Answer." }));

    await waitFor(() => {
      expect(screen.getByRole("textbox")).toHaveValue("");
    });
  });

  it("keeps the typed text when the turn is refused, so it can be retried", async () => {
    const stub = chatStub().post(sendTo("app_1"), () =>
      fails(429, "RATE_LIMITED", "Too many requests")
    );

    renderWithProviders(<ChatWorkspace />, { stub });
    await selectApplication();
    await type("Worth keeping");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Too many messages in the last minute. Wait a moment and try again."
    );
    expect(screen.getByRole("textbox")).toHaveValue("Worth keeping");
  });

  it("renders a 504 beside the message rather than as a toast that scrolls away", async () => {
    const stub = chatStub().post(sendTo("app_1"), () =>
      fails(504, "GATEWAY_TIMEOUT", "Upstream timeout")
    );

    renderWithProviders(<ChatWorkspace />, { stub });
    await selectApplication();
    await type("Slow one");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "The assistant took too long to answer and the turn was cancelled. The failed turn is saved in this conversation."
    );
  });

  it("will not send whitespace, and sends the trimmed text when it does send", async () => {
    const stub = chatStub().post(sendTo("app_1"), () =>
      ok({ conversationId: "conv_1", messageId: "m2", message: "Answer." })
    );

    renderWithProviders(<ChatWorkspace />, { stub });
    await selectApplication();

    await type("   ");
    expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();

    await userEvent.clear(screen.getByRole("textbox"));
    await type("  padded  ");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));

    await waitFor(() => {
      expect(stub.callsTo("POST", sendTo("app_1"))[0]?.body).toEqual({ message: "padded" });
    });
  });
});

describe("what gates the composer", () => {
  it("refuses to send before an application is chosen, and says why", async () => {
    const stub = chatStub();

    renderWithProviders(<ChatWorkspace />, { stub });
    await screen.findByRole("option", { name: "Shop (ACTIVE)" });

    expect(screen.getByRole("textbox")).toBeDisabled();
    expect(screen.getByText("Select an application first.")).toBeInTheDocument();
  });

  it("refuses to continue an archived conversation, which the backend would reject anyway", async () => {
    const stub = chatStub()
      .get(CONVERSATIONS, () => paged([aConversation({ status: "ARCHIVED", title: "Old thread" })], { total: 1 }))
      .get(messagesOf("conv_1"), () => paged([aMessage({ content: "Readable still" })], { total: 1 }));

    renderWithProviders(<ChatWorkspace />, { stub });
    await selectApplication();
    await userEvent.click(await screen.findByText("Old thread"));

    // Archived stays fully readable — it is continuing that is refused.
    expect(await screen.findByText("Readable still")).toBeInTheDocument();
    expect(screen.getByRole("textbox")).toBeDisabled();
    expect(screen.getByText("This conversation is archived and cannot be continued.")).toBeInTheDocument();
  });
});

describe("selection", () => {
  it("drops the selected conversation when the application changes", async () => {
    const stub = chatStub().get(APPLICATIONS, () =>
      paged(
        [
          anApplication({ integrationId: "app_1", applicationName: "Shop" }),
          anApplication({ integrationId: "app_2", applicationName: "Warehouse" })
        ],
        { total: 2 }
      )
    );

    renderWithProviders(<ChatWorkspace />, { stub });
    await selectApplication();
    await userEvent.click(await screen.findByText("Yesterday's orders"));
    expect(await screen.findByText("Conversation")).toBeInTheDocument();

    // A conversation belongs to one application; carrying the selection across
    // would point at one this application does not own.
    await userEvent.selectOptions(screen.getByLabelText("Application"), "app_2");

    // The panel's own copy, rather than the "New conversation" card title and
    // button that both also say it.
    expect(await screen.findByText("Send a message to start a new conversation.")).toBeInTheDocument();
  });

  it("scopes the conversation listing to the chosen application and never sends a companyId", async () => {
    const stub = chatStub();

    renderWithProviders(<ChatWorkspace />, { stub });
    await selectApplication();

    await waitFor(() => {
      expect(stub.callsTo("GET", CONVERSATIONS).length).toBeGreaterThan(0);
    });

    for (const call of stub.callsTo("GET", CONVERSATIONS)) {
      expect(call.query).toMatchObject({ applicationId: "app_1" });
      expect(call.query).not.toHaveProperty("companyId");
    }
  });

  it("asks for no conversations at all until an application is chosen", async () => {
    const stub = chatStub();

    renderWithProviders(<ChatWorkspace />, { stub });
    await screen.findByRole("option", { name: "Shop (ACTIVE)" });

    // The backend requires `applicationId`, so an unscoped request would be a
    // guaranteed 400 rather than an empty listing.
    expect(stub.callsTo("GET", CONVERSATIONS)).toHaveLength(0);
    expect(screen.getByText("Select an application to see its conversations.")).toBeInTheDocument();
  });
});

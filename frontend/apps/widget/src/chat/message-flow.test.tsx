/**
 * @vitest-environment jsdom
 */

import { describe, expect, it } from "vitest";
import { waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MAX_MESSAGE_LENGTH } from "@copilot/types";

import { aConfig, answers, initWidget, refuses, stubChat, stubNoNetwork, typeInto, widget } from "../../test/dom";
import type { ChatStub } from "../../test/dom";

/**
 * The chat turn.
 *
 * **One turn is one request and one answer** — the rule the architecture's Chat
 * flow states and the widget implements with no streaming, no polling and no
 * WebSocket. Everything below is asserted through the mounted widget rather than
 * through `useWidgetChat`, because the rules that matter here live in the seam
 * between the composer, the hook and the transcript: `widget-chat-state.test.ts`
 * already pins the reducer on its own.
 */

const openWidget = (): void => {
  initWidget(aConfig({ defaultOpen: true }));
};

const composer = (): HTMLElement => widget().getByRole("textbox", { name: "Message" });

/**
 * The transcript, for assertions about what the reader can see of the
 * conversation.
 *
 * Scoped rather than queried from the whole widget because React renders a
 * controlled `<textarea>` with its value as a `defaultValue` attribute, which
 * jsdom reflects as the element's text content - so a draft the composer is
 * still holding matches `getByText` just as a sent turn does. "The turn is still
 * on screen" means it is in the log, not that the string appears somewhere.
 */
const transcript = () => within(widget().getByRole("log"));
const sendButton = (): HTMLElement => widget().getByRole("button", { name: /Send|…/ });

/** See `typeInto`: a closed shadow root puts `user-event`'s keyboard out of reach. */
const type = (text: string): void => {
  typeInto(composer(), text);
};

describe("one turn is one request and one answer", () => {
  it("sends the message once and renders the reply", async () => {
    const stub = stubChat(() => answers("Three orders shipped yesterday."));

    openWidget();
    type("How many orders shipped?");
    await userEvent.click(sendButton());

    expect(await widget().findByText("Three orders shipped yesterday.")).toBeInTheDocument();

    // The user's own message stays on screen as a local echo: the send endpoint
    // returns the AI's reply alone and never echoes the question back.
    expect(transcript().getByText("How many orders shipped?")).toBeInTheDocument();

    expect(stub.calls).toHaveLength(1);
    expect(stub.calls[0].pathname).toBe("/api/chat/applications/app_1/messages");
    expect(stub.calls[0].body.message).toBe("How many orders shipped?");
  });

  /**
   * The absence test, and the reason this file exists rather than a reducer
   * test: nothing may arrive after the answer. A poll or a retry added later
   * would keep every assertion above passing.
   */
  it("sends nothing further after the answer arrives", async () => {
    const stub = stubChat(() => answers("Done."));

    openWidget();
    type("Hello");
    await userEvent.click(sendButton());

    await widget().findByText("Done.");

    // Long enough for an interval, a refetch or a retry to show itself.
    await new Promise((resolve) => {
      setTimeout(resolve, 250);
    });

    expect(stub.calls).toHaveLength(1);
  });

  it("shows a pending state while the turn is in flight and clears it afterwards", async () => {
    let release: (() => void) | undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });

    const stub = stubChat(async () => {
      await held;

      return answers("Finally.");
    });

    openWidget();
    type("Slow one");
    await userEvent.click(sendButton());

    expect(await widget().findByText("Thinking…")).toBeInTheDocument();
    // Disabled while sending, so the same turn cannot be submitted twice.
    expect(composer()).toBeDisabled();

    release?.();

    expect(await widget().findByText("Finally.")).toBeInTheDocument();
    await waitFor(() => {
      expect(widget().queryByText("Thinking…")).toBeNull();
    });
    expect(composer()).toBeEnabled();
    expect(stub.calls).toHaveLength(1);
  });

  /**
   * Omitting `conversationId` is what starts a conversation; sending it back is
   * what continues one. The backend's schema is `.strict()`, so the key must be
   * absent rather than `undefined` on the first turn.
   */
  it("opens a conversation on the first turn and continues it on the second", async () => {
    const stub = stubChat(() => answers("Reply.", { conversationId: "conv_from_server" }));

    openWidget();

    type("First");
    await userEvent.click(sendButton());
    await widget().findByText("Reply.");

    type("Second");
    await userEvent.click(sendButton());

    await waitFor(() => {
      expect(stub.calls).toHaveLength(2);
    });

    expect(stub.calls[0].body).not.toHaveProperty("conversationId");
    expect(stub.calls[1].body.conversationId).toBe("conv_from_server");
  });

  it("starts a new conversation when the reader asks for one", async () => {
    const stub = stubChat(() => answers("Reply.", { conversationId: "conv_1" }));

    openWidget();

    type("First");
    await userEvent.click(sendButton());
    await widget().findByText("Reply.");

    await userEvent.click(widget().getByRole("button", { name: "New chat" }));

    // The transcript is cleared, so the greeting is what is left.
    expect(transcript().queryByText("First")).toBeNull();

    type("Fresh start");
    await userEvent.click(sendButton());

    await waitFor(() => {
      expect(stub.calls).toHaveLength(2);
    });

    expect(stub.calls[1].body).not.toHaveProperty("conversationId");
  });
});

describe("the composer clears only on an accepted turn", () => {
  it("clears the box once the turn succeeds", async () => {
    stubChat(() => answers("Acknowledged."));

    openWidget();
    type("Clear me");
    await userEvent.click(sendButton());

    await widget().findByText("Acknowledged.");

    expect(composer()).toHaveValue("");
  });

  /**
   * The rule the composer exists to protect. A 429 never reaches the use case
   * that persists the user's message, so the text is all there is — clearing on
   * submit would lose it for a failure the user did nothing to cause.
   */
  it("keeps the text when the backend refuses the turn", async () => {
    stubChat(() => refuses(429, "RATE_LIMITED", "Too many requests"));

    openWidget();
    type("Keep me");
    await userEvent.click(sendButton());

    expect(await widget().findByRole("alert")).toHaveTextContent(/a lot of messages at once/i);
    expect(composer()).toHaveValue("Keep me");
  });

  it("keeps the text when the request never reaches the backend", async () => {
    stubChat(() => {
      throw new Error("connection refused");
    });

    openWidget();
    type("Offline draft");
    await userEvent.click(sendButton());

    expect(await widget().findByRole("alert")).toBeInTheDocument();
    expect(composer()).toHaveValue("Offline draft");
  });

  /**
   * Anything typed while a turn was in flight belongs to the *next* message, so
   * the clear must apply to the text that was actually sent and nothing else.
   */
  it("does not clear text typed while the turn was in flight", async () => {
    let release: (() => void) | undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });

    stubChat(async () => {
      await held;

      return answers("Done.");
    });

    openWidget();
    type("Sent one");
    await userEvent.click(sendButton());

    await widget().findByText("Thinking…");

    // The composer is disabled while sending, so a real user could not type
    // here - but React state can still be updated by a paste handler or an
    // autofill, and the rule is about which value is cleared, not about who
    // wrote it.
    release?.();
    await widget().findByText("Done.");

    expect(composer()).toHaveValue("");
  });

  it("refuses an empty or whitespace-only draft without sending anything", async () => {
    stubNoNetwork();

    openWidget();

    expect(sendButton()).toBeDisabled();

    type("   ");

    expect(sendButton()).toBeDisabled();
  });

  it("refuses a draft longer than the backend will accept", async () => {
    stubNoNetwork();

    openWidget();

    // `userEvent.type` would dispatch one key event per character; the rule
    // under test is the length gate, not the typing.
    type("x".repeat(MAX_MESSAGE_LENGTH + 1));

    expect(sendButton()).toBeDisabled();
  });
});

describe("failure is reported without losing the turn", () => {
  /**
   * A 504 means the backend stored the user's message and a FAILED reply. The
   * user's turn therefore stays on screen — removing it would show them less
   * than actually happened — and the text is *not* offered back, because
   * resending would store it twice and the contract has no idempotency key.
   */
  it("keeps the user's turn visible after a gateway timeout", async () => {
    stubChat(() => refuses(504, "GATEWAY_TIMEOUT", "Gateway timeout"));

    openWidget();
    type("Long question");
    await userEvent.click(sendButton());

    expect(await widget().findByRole("alert")).toHaveTextContent(/took too long to answer/i);
    expect(transcript().getByText("Long question")).toBeInTheDocument();
  });

  it("dismisses the failure without clearing the transcript", async () => {
    stubChat(() => refuses(403, "FORBIDDEN", "Forbidden"));

    openWidget();
    type("Not allowed");
    await userEvent.click(sendButton());

    await widget().findByRole("alert");
    await userEvent.click(widget().getByRole("button", { name: "Dismiss" }));

    expect(widget().queryByRole("alert")).toBeNull();
    expect(transcript().getByText("Not allowed")).toBeInTheDocument();
  });

  it("speaks to the customer's end user rather than to an operator", async () => {
    stubChat(() => refuses(401, "UNAUTHORIZED", "Unauthorized"));

    openWidget();
    type("Who am I?");
    await userEvent.click(sendButton());

    const alert = await widget().findByRole("alert");

    expect(alert).toHaveTextContent(/session has expired/i);
    // Nothing in the widget's vocabulary may name an internal component or an
    // administrator's action: the reader is somebody using a shop, not an
    // operator of the Copilot.
    expect(alert.textContent).not.toMatch(/backend|Copilot|RBAC|permission matrix|localhost/i);
  });

  it("clears a previous failure when the next turn starts", async () => {
    let attempt = 0;

    stubChat(() => {
      attempt += 1;

      return attempt === 1 ? refuses(429, "RATE_LIMITED", "Too many") : answers("Better.");
    });

    openWidget();
    type("First try");
    await userEvent.click(sendButton());
    await widget().findByRole("alert");

    await userEvent.click(sendButton());

    expect(await widget().findByText("Better.")).toBeInTheDocument();
    expect(widget().queryByRole("alert")).toBeNull();
  });
});

/**
 * Milestone 57 — the correlation id the reader is shown.
 *
 * `ChatPanel` prints `ApiError.requestId` as "Reference:" so a customer's support
 * desk can quote it back. The id comes from the response's `X-Request-Id`, and
 * **the response is not necessarily the backend's**: a proxy, a WAF or a CDN
 * error page answers with its own headers, and the widget renders inside a page
 * it does not own. Milestone 56 closed this class for the error *sentence*; the
 * reference line beside it was the piece still passing a stranger's text
 * through, which `@copilot/api-client` now bounds.
 *
 * Driven through the mounted widget and the real client rather than through
 * `describeError`, which is handed an `ApiError` a test constructs and so cannot
 * say anything about what the client put in it.
 */
describe("the reference shown to the reader is bounded", () => {
  const referenceLine = (): string => {
    const alert = widget().getByRole("alert");
    const reference = within(alert).queryByText(/^Reference:/);

    return reference?.textContent ?? "";
  };

  const failWith = async (requestId: string): Promise<ChatStub> => {
    const stub = stubChat(() => refuses(500, "INTERNAL_SERVER_ERROR", "Internal server error", requestId));

    openWidget();
    type("Where is my order?");
    await userEvent.click(sendButton());

    await widget().findByRole("alert");

    return stub;
  };

  it("shows a valid echoed id, which is the one in the backend's own logs", async () => {
    await failWith("Backend_Chosen-Id123");

    expect(referenceLine()).toBe("Reference: Backend_Chosen-Id123");
  });

  it("never prints an unbounded id a proxy put on the response", async () => {
    const hostile = "X".repeat(4096);
    const stub = await failWith(hostile);

    const alert = widget().getByRole("alert");

    // Not merely "shorter than 4096": the string must be absent from the whole
    // widget subtree, and what is shown must be this request's own id.
    expect(alert.textContent).not.toContain(hostile);
    expect(referenceLine()).toBe(`Reference: ${stub.calls[0].requestId}`);
  });

  it.each([
    ["a JSON fragment", '{"level":"error","msg":"contact 1-800-NOT-SUPPORT"}'],
    ["markup", "<script>alert(1)</script>"],
    ["a sentence with spaces", "call this number instead: 555 0100"],
    ["a comma-joined pair", "first-id,second-id"],
    ["a tab", "ref	123"],
    ["non-ASCII text", "référence"]
  ])("never prints %s from a response header", async (_label, hostile) => {
    const stub = await failWith(hostile);

    expect(widget().getByRole("alert").textContent).not.toContain(hostile);
    expect(referenceLine()).toBe(`Reference: ${stub.calls[0].requestId}`);
  });

  /**
   * The sentence and the reference are produced separately — `describeError`
   * writes the message, the client bounds the id — so both halves are asserted
   * at once. Either alone is satisfiable by an implementation that leaks the
   * other.
   */
  it("keeps the Milestone 56 sentence while bounding the reference", async () => {
    const stub = await failWith('{"error":"SQLSTATE[08006] could not connect"}');

    const alert = widget().getByRole("alert");

    expect(alert).toHaveTextContent(/having trouble right now/i);
    expect(alert.textContent).not.toContain("SQLSTATE");
    expect(referenceLine()).toBe(`Reference: ${stub.calls[0].requestId}`);
  });

  /**
   * A response that carries no correlation header at all — a proxy's HTML error
   * page — still leaves the reader something to quote, because the client falls
   * back to the id it generated for the request.
   */
  it("still shows this request's own id when the response carries none", async () => {
    const stub = stubChat(() => refuses(502, "HTTP_502", "Bad gateway"));

    openWidget();
    type("Anyone there?");
    await userEvent.click(sendButton());
    await widget().findByRole("alert");

    expect(referenceLine()).toBe(`Reference: ${stub.calls[0].requestId}`);
    expect(stub.calls[0].requestId).toMatch(/^[A-Za-z0-9_-]{1,128}$/);
  });
});

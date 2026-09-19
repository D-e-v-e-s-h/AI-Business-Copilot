/**
 * @vitest-environment jsdom
 */

import { describe, expect, it, vi } from "vitest";
import userEvent from "@testing-library/user-event";

import {
  TEST_TOKEN,
  aConfig,
  answers,
  initWidget,
  stubChat,
  stubNoNetwork,
  typeInto,
  widget
} from "../../test/dom";

/**
 * AUTHENTICATION MODEL (Architecture_Design.excalidraw): the Copilot provides no
 * login or signup. The customer's application authenticates its user and issues
 * the JWT; the widget only asks for the current one and attaches it as a Bearer
 * token.
 *
 * What is asserted here is mostly *absence* — the widget never caches, decodes,
 * stores or refreshes a token, and it has nowhere to fall back to when the host
 * cannot supply one. Those are the properties that would quietly stop being true
 * if somebody added a convenience later.
 */

const openWidget = (config = aConfig()): void => {
  initWidget({ ...config, defaultOpen: true });
};

const composer = (): HTMLElement => widget().getByRole("textbox", { name: "Message" });
const sendButton = (): HTMLElement => widget().getByRole("button", { name: /Send|…/ });

const send = async (text: string): Promise<void> => {
  typeInto(composer(), text);
  await userEvent.click(sendButton());
};

describe("the host's token reaches the backend", () => {
  it("attaches the token the host returned as a Bearer token", async () => {
    const stub = stubChat(() => answers("Hello."));

    openWidget();
    await send("Hi");

    await widget().findByText("Hello.");

    expect(stub.calls[0].authorization).toBe(`Bearer ${TEST_TOKEN}`);
  });

  /**
   * Called per request, not once at `init`.
   *
   * The host's token expires, and the widget has no way to refresh it — asking
   * again each time is the whole mechanism by which a long-lived widget keeps
   * working. Caching the first token would look correct for a session and then
   * start failing with 401s nobody could explain.
   */
  it("asks the host for a token on every turn, and sends whatever it gets", async () => {
    const tokenProvider = vi
      .fn<() => Promise<string>>()
      .mockResolvedValueOnce("token-one")
      .mockResolvedValueOnce("token-two");

    const stub = stubChat(() => answers("Ok."));

    openWidget(aConfig({ tokenProvider }));

    await send("First");
    await widget().findByText("Ok.");

    await send("Second");

    await vi.waitFor(() => {
      expect(stub.calls).toHaveLength(2);
    });

    expect(tokenProvider).toHaveBeenCalledTimes(2);
    expect(stub.calls[0].authorization).toBe("Bearer token-one");
    expect(stub.calls[1].authorization).toBe("Bearer token-two");
  });

  it("does not call the host for a token before there is a request to make", () => {
    const tokenProvider = vi.fn<() => Promise<string>>().mockResolvedValue(TEST_TOKEN);

    stubNoNetwork();
    openWidget(aConfig({ tokenProvider }));

    // Mounting and opening the panel are not requests. A token fetched here
    // would be a token fetched for every page view that never used the widget.
    expect(tokenProvider).not.toHaveBeenCalled();
  });
});

describe("a host that cannot supply a token", () => {
  /**
   * The widget must not fall back to sending the request unauthenticated. It has
   * no credentials of its own and no login to offer, so the only correct outcome
   * is to stop and say so.
   */
  it("reports the failure and sends nothing when the host's provider throws", async () => {
    const tokenProvider = vi.fn<() => Promise<string>>().mockRejectedValue(new Error("Session lookup failed"));

    stubNoNetwork();
    openWidget(aConfig({ tokenProvider }));

    await send("Anything");

    expect(await widget().findByRole("alert")).toBeInTheDocument();
    expect(tokenProvider).toHaveBeenCalledTimes(1);
    // `stubNoNetwork` fails the test if a request is made, so reaching this line
    // is the assertion that none was.
  });

  it("keeps the text so the turn can be retried once the host recovers", async () => {
    const tokenProvider = vi.fn<() => Promise<string>>().mockRejectedValue(new Error("Session lookup failed"));

    stubNoNetwork();
    openWidget(aConfig({ tokenProvider }));

    await send("Worth keeping");

    await widget().findByRole("alert");

    expect(composer()).toHaveValue("Worth keeping");
  });

  /**
   * **Milestone 55 pinned the leak here; Milestone 56 closed it.**
   *
   * `describeError` used to pass a non-`ApiError`'s own `message` straight
   * through, on the argument that a host rejecting with "Your session expired,
   * please sign in again" writes a better sentence than any generic one. The
   * other half of that choice decided it: the widget cannot tell that message
   * apart from the database error below, and the reader is somebody on the
   * customer's checkout page.
   *
   * The host's wording now goes to `onError` — where a developer can read it —
   * and the user reads a fixed sentence. Both halves are asserted together,
   * because either one alone would be satisfiable by a worse implementation.
   */
  it("keeps the host's rejection message away from the end user", async () => {
    const rejection = new Error("SQLSTATE[08006] could not connect to session store");
    const tokenProvider = vi.fn<() => Promise<string>>().mockRejectedValue(rejection);
    const onError = vi.fn();

    stubNoNetwork();
    openWidget(aConfig({ tokenProvider, onError }));

    await send("Anything");

    const alert = await widget().findByRole("alert");

    expect(alert).not.toHaveTextContent(/SQLSTATE/);
    expect(alert).toHaveTextContent("Something went wrong. Please try again.");

    // The host still gets the whole thing, unaltered.
    expect(onError).toHaveBeenCalledWith(rejection);
  });

  /** The same sentence whether the host rejected with nothing or with too much. */
  it("says the same safe thing when the host rejects with nothing to say", async () => {
    const tokenProvider = vi.fn<() => Promise<string>>().mockRejectedValue(new Error(""));

    stubNoNetwork();
    openWidget(aConfig({ tokenProvider }));

    await send("Anything");

    expect(await widget().findByRole("alert")).toHaveTextContent(/Something went wrong\. Please try again\./);
  });

  it("recovers on the next turn once the host can supply a token again", async () => {
    const tokenProvider = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(new Error("Not ready"))
      .mockResolvedValue("recovered-token");

    const stub = stubChat(() => answers("Back in business."));

    openWidget(aConfig({ tokenProvider }));

    await send("First attempt");
    await widget().findByRole("alert");
    expect(stub.calls).toHaveLength(0);

    await userEvent.click(sendButton());

    expect(await widget().findByText("Back in business.")).toBeInTheDocument();
    expect(stub.calls).toHaveLength(1);
    expect(stub.calls[0].authorization).toBe("Bearer recovered-token");
  });
});

/**
 * The widget stores nothing. There is no token in `localStorage`, none in
 * `sessionStorage`, and no cookie set on the customer's domain — the host owns
 * the session and the widget is a pass-through.
 */
describe("the widget persists no credential", () => {
  it("leaves browser storage untouched across a full turn", async () => {
    stubChat(() => answers("Done."));

    openWidget();
    await send("Hello");
    await widget().findByText("Done.");

    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
    expect(document.cookie).toBe("");
  });
});

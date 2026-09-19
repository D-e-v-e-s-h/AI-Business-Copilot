/**
 * @vitest-environment jsdom
 */

import { describe, expect, it, vi } from "vitest";
import userEvent from "@testing-library/user-event";
import { ApiError } from "@copilot/api-client";

import {
  aConfig,
  answers,
  expectInitToThrow,
  initWidget,
  refuses,
  stubChat,
  stubNoNetwork,
  typeInto,
  widget
} from "../../test/dom";

/**
 * ERROR HANDLING FLOW (Architecture_Design.excalidraw, Milestone 56):
 *
 *   Widget internal error
 *     -> safe user-facing error message
 *     -> optional onError callback
 *     -> host application diagnostics
 *
 * Two claims are being tested, and they pull in opposite directions. The user
 * must never read a raw backend, transport or `tokenProvider` detail; the host
 * developer must be able to read exactly that, or the widget is a black box in
 * their production logs. So each test below asserts both halves of the same
 * failure — what the callback received, and what the panel rendered.
 *
 * Driven through `init()` rather than by calling `useWidgetChat` directly: the
 * point is that a config field a customer writes reaches the error path, and
 * every hop between the two is part of the claim.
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

const INTERNAL = "SQLSTATE[08006] could not connect to session store at 10.0.3.7:5432";

describe("onError is optional", () => {
  it("changes nothing about a successful turn when it is absent", async () => {
    stubChat(() => answers("Hello."));

    openWidget();
    await send("Hi");

    expect(await widget().findByText("Hello.")).toBeInTheDocument();
  });

  it("still reports the failure safely when the host supplies no callback", async () => {
    const tokenProvider = vi.fn<() => Promise<string>>().mockRejectedValue(new Error(INTERNAL));

    stubNoNetwork();
    openWidget(aConfig({ tokenProvider }));

    await send("Anything");

    const alert = await widget().findByRole("alert");

    expect(alert).toHaveTextContent("Something went wrong. Please try again.");
    expect(alert).not.toHaveTextContent(/SQLSTATE/);
  });

  it("is rejected at init when it is not a function", () => {
    // The same treatment `tokenProvider` gets: a diagnostics channel that turns
    // out not to be callable would otherwise be discovered only once something
    // had already failed, which is the worst moment to learn it was never wired.
    expectInitToThrow({ ...aConfig(), onError: "please log this" }, /onError must be a function/);
  });
});

describe("a rejected tokenProvider", () => {
  it("hands the host the original Error while the user reads a safe sentence", async () => {
    const rejection = new Error(INTERNAL);
    const tokenProvider = vi.fn<() => Promise<string>>().mockRejectedValue(rejection);
    const onError = vi.fn();

    stubNoNetwork();
    openWidget(aConfig({ tokenProvider, onError }));

    await send("Anything");

    const alert = await widget().findByRole("alert");

    // The host gets the object itself, not a copy and not a string: its `cause`
    // and its stack are the reason the callback exists.
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledWith(rejection);
    expect(onError.mock.calls[0][0]).toBe(rejection);

    // The user gets none of it.
    expect(alert).not.toHaveTextContent(/SQLSTATE/);
    expect(alert).not.toHaveTextContent(/10\.0\.3\.7/);
    expect(alert).toHaveTextContent("Something went wrong. Please try again.");
  });

  it("does not leak the internal detail anywhere in the rendered widget", async () => {
    const tokenProvider = vi.fn<() => Promise<string>>().mockRejectedValue(new Error(INTERNAL));

    stubNoNetwork();
    openWidget(aConfig({ tokenProvider }));

    await send("Anything");
    await widget().findByRole("alert");

    // Not just the alert: the whole shadow tree, in case a future change renders
    // the failure somewhere else as well.
    expect(widget().queryByText(/SQLSTATE/)).toBeNull();
    expect(document.body.textContent ?? "").not.toContain("SQLSTATE");
  });
});

describe("what the callback receives", () => {
  it("receives the original error, not describeError's output", async () => {
    const onError = vi.fn();

    stubChat(() => refuses(409, "CONFLICT", INTERNAL));

    openWidget(aConfig({ onError }));
    await send("Anything");

    await widget().findByRole("alert");

    expect(onError).toHaveBeenCalledTimes(1);

    const received = onError.mock.calls[0][0] as ApiError;

    // The real `ApiError` the shared client built, with the backend's own words
    // and its code and correlation id intact.
    expect(received).toBeInstanceOf(ApiError);
    expect(received.message).toBe(INTERNAL);
    expect(received.code).toBe("CONFLICT");
    expect(received.status).toBe(409);
    expect(received.requestId).not.toBeNull();

    // And emphatically not the described string the panel is showing.
    expect(received).not.toBe("That request could not be completed. Please try again.");
    expect(typeof received).not.toBe("string");
    expect(widget().getByRole("alert")).toHaveTextContent("That request could not be completed. Please try again.");
  });

  it("is not called at all when a turn succeeds", async () => {
    const onError = vi.fn();

    stubChat(() => answers("All good."));

    openWidget(aConfig({ onError }));
    await send("Hi");

    await widget().findByText("All good.");

    expect(onError).not.toHaveBeenCalled();
  });

  it("is called once per failed turn", async () => {
    const onError = vi.fn();

    stubChat(() => refuses(429, "RATE_LIMITED", "Too many requests."));

    openWidget(aConfig({ onError }));

    await send("One");
    await widget().findByRole("alert");

    expect(onError).toHaveBeenCalledTimes(1);

    await userEvent.click(sendButton());

    await vi.waitFor(() => {
      expect(onError).toHaveBeenCalledTimes(2);
    });
  });
});

describe("a callback that throws", () => {
  /**
   * The host's logger belongs to the customer's page and runs at the worst
   * possible moment — something has already failed. If its own failure
   * propagated it would replace the message the user was about to read, and in
   * `useWidgetChat` it would escape as an unhandled rejection inside somebody
   * else's application.
   */
  it("still shows the user the safe message", async () => {
    const onError = vi.fn(() => {
      throw new Error("the host's logger is broken");
    });

    stubChat(() => refuses(500, "INTERNAL_SERVER_ERROR", INTERNAL));

    openWidget(aConfig({ onError }));
    await send("Anything");

    const alert = await widget().findByRole("alert");

    expect(onError).toHaveBeenCalledTimes(1);
    expect(alert).toHaveTextContent("The assistant is having trouble right now. Please try again in a moment.");
    expect(alert).not.toHaveTextContent(/SQLSTATE/);
    expect(alert).not.toHaveTextContent(/logger is broken/);
  });

  it("leaves the widget working for the next turn", async () => {
    const onError = vi.fn(() => {
      throw new Error("the host's logger is broken");
    });

    let firstTurn = true;

    stubChat(() => {
      if (firstTurn) {
        firstTurn = false;

        return refuses(429, "RATE_LIMITED", "Too many requests.");
      }

      return answers("Recovered.");
    });

    openWidget(aConfig({ onError }));

    await send("First");
    await widget().findByRole("alert");

    await userEvent.click(sendButton());

    expect(await widget().findByText("Recovered.")).toBeInTheDocument();
  });

  it("lets no second error escape", async () => {
    const unhandled = vi.fn();

    // A rejection escaping `useWidgetChat` would arrive here, since nothing
    // above the composer's own catch would be left to handle it.
    window.addEventListener("unhandledrejection", unhandled);

    const onError = vi.fn(() => {
      throw new Error("the host's logger is broken");
    });

    stubChat(() => refuses(429, "RATE_LIMITED", "Too many requests."));

    openWidget(aConfig({ onError }));

    try {
      await send("Anything");
      await widget().findByRole("alert");

      // A turn of the event loop for any rejection to surface.
      await new Promise((resolve) => {
        setTimeout(resolve, 0);
      });

      expect(unhandled).not.toHaveBeenCalled();

      // The failure the user reads is still the chat's, not the logger's — the
      // callback's throw was swallowed rather than allowed to take over.
      expect(widget().getByRole("alert")).toHaveTextContent("That was a lot of messages at once");
      expect(widget().getByRole("alert")).not.toHaveTextContent(/logger is broken/);
    } finally {
      window.removeEventListener("unhandledrejection", unhandled);
    }
  });
});

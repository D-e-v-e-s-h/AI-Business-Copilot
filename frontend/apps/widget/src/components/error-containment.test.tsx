/**
 * @vitest-environment jsdom
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import userEvent from "@testing-library/user-event";

import { aConfig, answers, destroyWidget, hostElements, initWidget, stubChat, widget } from "../../test/dom";

/**
 * RENDER-ERROR CONTAINMENT (Milestone 58).
 *
 * Milestone 56 proved the widget's *asynchronous* failures are safe. This file
 * covers the other half: a component that throws while rendering. Left alone
 * React unmounts the whole root, rethrows into the customer's application and
 * leaves the host element behind as an empty shell — the widget disappears
 * without a word and the page gets an error it did not cause.
 *
 * **The crash is forced by mocking one leaf module**, not by feeding malformed
 * data. `ChatPanel` is the inner boundary's only child, so replacing it with a
 * component that throws exercises exactly the path under test while everything
 * else — `init()`, `mountWidget`, `createWidgetHost`, the Shadow DOM, the React
 * root and its callbacks, `WidgetRoot`, the `Launcher` — stays real. A
 * data-shaped crash would depend on which line happened to dereference the bad
 * value and would drift with unrelated edits.
 *
 * **What "does not escape" means here, precisely.** jsdom is not a browser, so
 * these tests prove containment *in jsdom*: no `error` event on `window`, no
 * `unhandledrejection`, and nothing written to the console. Vitest additionally
 * fails a file outright on an unhandled error, so a green run is corroborating
 * evidence rather than the whole claim. A real browser is Milestone 59's job.
 */

const BOOM = new Error("render exploded: SELECT * FROM secrets WHERE id = 42");

/**
 * Whether the mocked `ChatPanel` should throw. A module factory is hoisted above
 * the file body and evaluated once, so the switch lives in a mutable object the
 * factory closes over — that keeps one mock serving both the crashing tests and
 * the ones that need the panel to render normally afterwards.
 */
const panel = { explode: false };

vi.mock("../chat/chat-panel", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../chat/chat-panel")>();

  return {
    ...actual,
    ChatPanel: (props: Parameters<typeof actual.ChatPanel>[0]) => {
      if (panel.explode) {
        throw BOOM;
      }

      return actual.ChatPanel(props);
    }
  };
});

/** Everything that would carry a render failure out of the widget. */
interface Escapes {
  windowErrors: ErrorEvent[];
  rejections: unknown[];
  console: ReturnType<typeof vi.spyOn>[];
}

let escapes: Escapes;

const onWindowError = (event: ErrorEvent): void => {
  escapes.windowErrors.push(event);
};

const onRejection = (event: PromiseRejectionEvent): void => {
  escapes.rejections.push(event.reason);
};

beforeEach(() => {
  panel.explode = false;

  escapes = {
    windowErrors: [],
    rejections: [],
    // Spied rather than silenced: the assertion is that the widget writes
    // nothing, and `apps/widget/src` contains no `console.*` by rule. React's
    // own defaults would write here, which is exactly what the root callbacks
    // in `mount.tsx` replace.
    console: [
      vi.spyOn(console, "error").mockImplementation(() => undefined),
      vi.spyOn(console, "warn").mockImplementation(() => undefined),
      vi.spyOn(console, "log").mockImplementation(() => undefined)
    ]
  };

  window.addEventListener("error", onWindowError);
  window.addEventListener("unhandledrejection", onRejection as EventListener);
});

afterEach(() => {
  window.removeEventListener("error", onWindowError);
  window.removeEventListener("unhandledrejection", onRejection as EventListener);
});

/** Asserts the failure stayed inside the widget. */
const expectNothingEscaped = (): void => {
  expect(escapes.windowErrors).toEqual([]);
  expect(escapes.rejections).toEqual([]);

  for (const spy of escapes.console) {
    expect(spy).not.toHaveBeenCalled();
  }
};

const openCrashedWidget = (overrides: Parameters<typeof aConfig>[0] = {}) => {
  panel.explode = true;
  stubChat(() => answers("unreachable"));

  return initWidget(aConfig({ defaultOpen: true, ...overrides }));
};

describe("a render failure does not escape into the customer's page", () => {
  it("writes nothing to the console and raises no uncaught error", () => {
    openCrashedWidget();

    expectNothingEscaped();
  });

  it("leaves the widget mounted rather than tearing the root down", () => {
    openCrashedWidget();

    // The launcher is outside the inner boundary and must survive: a crash in
    // the panel is not a reason to take the whole widget off the page.
    expect(widget().getByRole("button", { name: /AI Assistant/i })).toBeInTheDocument();
    expect(hostElements()).toHaveLength(1);
  });

  it("reports nothing to a host that configured no callback", () => {
    openCrashedWidget();

    // The absence test: no callback, no console, no escape — the failure is
    // simply contained.
    expectNothingEscaped();
    expect(widget().getByRole("alert")).toBeInTheDocument();
  });
});

describe("the fallback the user sees", () => {
  it("states that the assistant could not be displayed", () => {
    openCrashedWidget();

    expect(widget().getByRole("alert")).toHaveTextContent(/could not be displayed/i);
  });

  it("never shows the error's message, stack or class", () => {
    openCrashedWidget();

    const rendered = widget().getByRole("alert").parentElement?.textContent ?? "";

    expect(rendered).not.toContain("render exploded");
    expect(rendered).not.toContain("SELECT * FROM secrets");
    expect(rendered).not.toContain("Error");
    expect(rendered).not.toMatch(/at \w+ \(/);
  });

  it("keeps a working close control, so the panel is not a dead end", async () => {
    openCrashedWidget();

    await userEvent.click(widget().getByRole("button", { name: "Close" }));

    expect(widget().queryByRole("alert")).toBeNull();
    // The launcher is still there to reopen with.
    expect(widget().getByRole("button", { name: /AI Assistant/i })).toBeInTheDocument();
  });

  it("offers no New chat action, which would reset a conversation that never rendered", () => {
    openCrashedWidget();

    expect(widget().queryByRole("button", { name: "New chat" })).toBeNull();
  });
});

describe("closing and reopening rebuilds a clean boundary", () => {
  it("shows the working panel again once the cause is gone", async () => {
    openCrashedWidget();

    expect(widget().getByRole("alert")).toBeInTheDocument();

    await userEvent.click(widget().getByRole("button", { name: "Close" }));

    // The boundary lives inside `open ? … : null`, so closing unmounted it.
    // Reopening constructs a new one with no failure recorded — no reset API and
    // no key juggling involved.
    panel.explode = false;
    await userEvent.click(widget().getByRole("button", { name: /AI Assistant/i }));

    expect(widget().queryByRole("alert")).toBeNull();
    expect(widget().getByRole("textbox", { name: "Message" })).toBeInTheDocument();
  });

  it("shows the fallback again if it crashes a second time", async () => {
    openCrashedWidget();

    await userEvent.click(widget().getByRole("button", { name: "Close" }));
    await userEvent.click(widget().getByRole("button", { name: /AI Assistant/i }));

    expect(widget().getByRole("alert")).toHaveTextContent(/could not be displayed/i);
    expectNothingEscaped();
  });
});

describe("the host is told, through the callback it already had", () => {
  it("receives the original error object, not a described string", () => {
    const onError = vi.fn();

    openCrashedWidget({ onError });

    expect(onError).toHaveBeenCalled();
    // Identity, not shape: the host debugs with the error it was actually
    // thrown, message and stack intact.
    expect(onError.mock.calls.every(([error]) => error === BOOM)).toBe(true);
  });

  /**
   * **The call count was measured, not assumed — and StrictMode does not double
   * it.**
   *
   * `mount.tsx` wraps the tree in `<StrictMode>`, and the widget's Vitest config
   * deliberately does not substitute `NODE_ENV=production`, so this file runs the
   * *development* React: the one that re-invokes a failing render. The worry was
   * that it would therefore report one failure twice here while the production
   * IIFE reported it once, making any exact count a lie in one build or the
   * other.
   *
   * Measured, the count is **one**. React 19.3 re-runs the render but reports the
   * error to `onCaughtError` once, so development and production agree and the
   * assertion can be exact. It is pinned at exactly one deliberately: this is the
   * test that would fail if a future change reported from
   * `WidgetErrorBoundary.componentDidCatch` as well as from the root callback,
   * which is the duplication the two-file split exists to prevent. `mount.tsx`
   * holds no de-duplication state, so nothing here is being papered over.
   */
  it("reports exactly once per failure, carrying the same error", () => {
    const onError = vi.fn();

    openCrashedWidget({ onError });

    expect(onError).toHaveBeenCalledTimes(1);
    expect(new Set(onError.mock.calls.map(([error]) => error))).toEqual(new Set([BOOM]));
  });

  it("contains a callback that throws, leaving the fallback and the page intact", () => {
    const onError = vi.fn(() => {
      throw new Error("the host's own logger is broken");
    });

    openCrashedWidget({ onError });

    expect(onError).toHaveBeenCalled();
    // The host's diagnostics failing must not become a second failure, and must
    // not cost the user the message they were about to read.
    expect(widget().getByRole("alert")).toHaveTextContent(/could not be displayed/i);
    expectNothingEscaped();
  });
});

describe("destroy() still works after a render failure", () => {
  it("removes the host element and leaves nothing behind", () => {
    const instance = openCrashedWidget();

    destroyWidget(instance);

    expect(hostElements()).toHaveLength(0);
    expectNothingEscaped();
  });

  it("does not throw when the widget crashed before destroy", () => {
    const instance = openCrashedWidget();

    expect(() => {
      destroyWidget(instance);
    }).not.toThrow();
  });
});

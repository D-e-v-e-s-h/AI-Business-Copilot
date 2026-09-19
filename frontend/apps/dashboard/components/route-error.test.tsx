import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { ROUTE_ERROR_MESSAGE, RouteError } from "./route-error";

/**
 * The dashboard's render-error UI (Milestone 58).
 *
 * `RouteError` is mounted directly rather than through the provider harness: it
 * is deliberately independent of React Query, the toast context and the token
 * provider, because `app/global-error.tsx` replaces the root layout and none of
 * those exist there. A test that supplied them would prove less than this one.
 *
 * **What this file cannot cover.** Next's wiring — that a throw inside a
 * `(dashboard)` page actually lands in `error.tsx`, that a throw in the root
 * layout lands in `global-error.tsx`, and that `retry()` re-fetches the segment —
 * is framework behaviour that needs a real browser and a running server.
 * Milestone 59. What is testable here is the whole of the safety rule, which is
 * the part that was ours to get right.
 */

/**
 * An error shaped like one that reached a Client Component: real message, real
 * stack. This is the case Next does *not* sanitise — it replaces the message only
 * for errors thrown on the server — so it is the one the component has to be safe
 * against on its own.
 */
const clientError = (digest?: string): Error & { digest?: string } => {
  const error = new Error("Cannot read properties of undefined (reading 'customerEmail')");
  error.stack = "Error: Cannot read properties of undefined\n    at ReportsList (webpack://./features/reports:42:19)";

  return digest === undefined ? error : Object.assign(error, { digest });
};

describe("the sentence the operator reads", () => {
  it("states what happened and that trying again may resolve it", () => {
    render(<RouteError error={clientError()} retry={vi.fn()} />);

    expect(screen.getByRole("alert")).toHaveTextContent(ROUTE_ERROR_MESSAGE);
  });

  it("carries a heading, and global-error can replace it", () => {
    const { unmount } = render(<RouteError error={clientError()} retry={vi.fn()} />);

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(/could not be displayed/i);
    unmount();

    render(<RouteError error={clientError()} retry={vi.fn()} heading="The dashboard could not be displayed" />);

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("The dashboard could not be displayed");
  });

  it("names no internal component, framework or infrastructure detail", () => {
    render(<RouteError error={clientError("abc123")} retry={vi.fn()} />);

    expect(screen.getByRole("alert").textContent).not.toMatch(/webpack|next\.js|react|firestore|redis|localhost/i);
  });
});

describe("the error's own text never reaches the DOM", () => {
  it("renders neither the message nor any fragment of it", () => {
    const error = clientError("abc123");

    render(<RouteError error={error} retry={vi.fn()} />);

    // The whole container, not just the alert: a leak anywhere in the subtree is
    // a leak.
    const rendered = document.body.textContent ?? "";

    expect(rendered).not.toContain(error.message);
    expect(rendered).not.toContain("customerEmail");
    expect(rendered).not.toContain("Cannot read properties");
  });

  it("renders no stack frame", () => {
    const error = clientError("abc123");

    render(<RouteError error={error} retry={vi.fn()} />);

    const rendered = document.body.textContent ?? "";

    expect(rendered).not.toContain(error.stack);
    expect(rendered).not.toMatch(/\s+at \w+ \(/);
    expect(rendered).not.toContain("ReportsList");
  });

  /**
   * The stricter half of decision D1: the dashboard's existing `describeChatError`
   * returns `error.message` for an unmapped code, and this component must not
   * follow it. A render crash is a JavaScript internal, not a sentence a backend
   * handler wrote for a reader.
   */
  it("does not fall back to the message even when there is no digest to show instead", () => {
    const error = clientError();

    render(<RouteError error={error} retry={vi.fn()} />);

    expect(document.body.textContent).not.toContain(error.message);
    expect(screen.getByRole("alert")).toHaveTextContent(ROUTE_ERROR_MESSAGE);
  });
});

describe("the digest is the only thing shown about the failure", () => {
  it("shows it as a reference when Next produced one", () => {
    render(<RouteError error={clientError("7f3c9a1e")} retry={vi.fn()} />);

    expect(screen.getByText(/^Reference:/)).toHaveTextContent("Reference: 7f3c9a1e");
  });

  it("shows no reference line at all when there is no digest", () => {
    render(<RouteError error={clientError()} retry={vi.fn()} />);

    expect(screen.queryByText(/^Reference:/)).toBeNull();
  });

  it("shows no reference line for an empty digest, rather than an empty one", () => {
    // An empty "Reference:" invites an operator to quote something that does not
    // exist — the same rule the widget's reference line follows.
    render(<RouteError error={clientError("")} retry={vi.fn()} />);

    expect(screen.queryByText(/^Reference:/)).toBeNull();
  });
});

describe("recovery is retry(), and nothing more", () => {
  it("calls retry once per press", async () => {
    const retry = vi.fn();

    render(<RouteError error={clientError()} retry={retry} />);

    await userEvent.click(screen.getByRole("button", { name: "Try again" }));

    expect(retry).toHaveBeenCalledTimes(1);
  });

  it("does not call retry on its own, so a broken page cannot loop", () => {
    const retry = vi.fn();

    render(<RouteError error={clientError()} retry={retry} />);

    // No effect, no timer, no attempt counter: this milestone adds no retry logic
    // beyond the button the framework already gives us.
    expect(retry).not.toHaveBeenCalled();
  });

  it("calls retry again on a second press", async () => {
    const retry = vi.fn();

    render(<RouteError error={clientError()} retry={retry} />);

    const button = screen.getByRole("button", { name: "Try again" });
    await userEvent.click(button);
    await userEvent.click(button);

    expect(retry).toHaveBeenCalledTimes(2);
  });
});

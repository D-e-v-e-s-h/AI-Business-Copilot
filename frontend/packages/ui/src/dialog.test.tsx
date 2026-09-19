import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { Dialog } from "./dialog";

/**
 * `Dialog` — the component that carried the Milestone 54 accessibility defect,
 * and the reason this package has a suite at all.
 *
 * It was shipped announcing itself as a modal with no accessible name, so a
 * screen-reader user was told a dialog had opened but not which one. Every
 * dialog in the dashboard and the widget is this component, so the guard belongs
 * here rather than in either consumer.
 */

const noop = (): void => {
  /* the tests that care supply their own */
};

describe("accessible name", () => {
  it("names the dialog from its heading", () => {
    render(
      <Dialog open title="Rename conversation" onClose={noop}>
        <p>Body</p>
      </Dialog>
    );

    // By name, not by bare role: this query fails if `aria-labelledby` is ever
    // dropped, which is exactly the regression being guarded.
    expect(screen.getByRole("dialog", { name: "Rename conversation" })).toBeInTheDocument();
  });

  it("points aria-labelledby at the heading it actually rendered", () => {
    render(
      <Dialog open title="Delete report" onClose={noop}>
        <p>Body</p>
      </Dialog>
    );

    const dialog = screen.getByRole("dialog");
    const labelledBy = dialog.getAttribute("aria-labelledby");
    const heading = within(dialog).getByRole("heading", { name: "Delete report" });

    expect(labelledBy).not.toBeNull();
    expect(heading.id).toBe(labelledBy);
  });

  /**
   * An empty `aria-labelledby` would name the dialog `""` — worse than unnamed,
   * because assistive technology reports a name that is blank rather than
   * falling back to the content. So the attribute is omitted entirely when there
   * is no heading to point at.
   */
  it("omits aria-labelledby entirely when there is no title", () => {
    render(
      <Dialog open onClose={noop}>
        <p>Body</p>
      </Dialog>
    );

    expect(screen.getByRole("dialog")).not.toHaveAttribute("aria-labelledby");
  });

  /**
   * `useId` rather than a fixed string, because the dashboard mounts one dialog
   * pair per conversation row. A shared id would point every dialog on the page
   * at the first heading in the document.
   */
  it("gives two dialogs on one page distinct heading ids", () => {
    render(
      <>
        <Dialog open title="First" onClose={noop}>
          <p>One</p>
        </Dialog>
        <Dialog open title="Second" onClose={noop}>
          <p>Two</p>
        </Dialog>
      </>
    );

    const [first, second] = screen.getAllByRole("dialog");

    expect(first.getAttribute("aria-labelledby")).not.toBe(second.getAttribute("aria-labelledby"));
    expect(screen.getByRole("dialog", { name: "First" })).toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "Second" })).toBeInTheDocument();
  });
});

describe("modal semantics", () => {
  it("marks itself as modal", () => {
    render(
      <Dialog open title="Confirm" onClose={noop}>
        <p>Body</p>
      </Dialog>
    );

    expect(screen.getByRole("dialog")).toHaveAttribute("aria-modal", "true");
  });

  it("renders nothing at all while closed", () => {
    render(
      <Dialog open={false} title="Confirm" onClose={noop}>
        <p>Body</p>
      </Dialog>
    );

    expect(screen.queryByRole("dialog")).toBeNull();
    // Not merely hidden: the children must not be in the tree, or a form inside
    // a closed dialog would still be submitted with the page.
    expect(screen.queryByText("Body")).toBeNull();
  });

  /**
   * In place rather than through a portal. A portal targets `document.body`,
   * which is outside the widget's Shadow DOM — the dialog would escape into the
   * customer's page, where their CSS applies and the widget's does not.
   */
  it("renders in place rather than portalling to the body", () => {
    const { container } = render(
      <div data-testid="host">
        <Dialog open title="Inline" onClose={noop}>
          <p>Body</p>
        </Dialog>
      </div>
    );

    const host = within(container).getByTestId("host");

    expect(host.contains(screen.getByRole("dialog"))).toBe(true);
  });

  it("renders its children", () => {
    render(
      <Dialog open title="Confirm" onClose={noop}>
        <p>Are you sure?</p>
      </Dialog>
    );

    expect(within(screen.getByRole("dialog")).getByText("Are you sure?")).toBeInTheDocument();
  });
});

describe("closing", () => {
  it("closes when the backdrop is clicked", async () => {
    const onClose = vi.fn();

    const { container } = render(
      <Dialog open title="Confirm" onClose={onClose}>
        <p>Body</p>
      </Dialog>
    );

    const backdrop = container.querySelector('[role="presentation"]');

    expect(backdrop).not.toBeNull();

    await userEvent.click(backdrop as HTMLElement);

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  /**
   * The other half of the same rule, and the one a naive backdrop handler gets
   * wrong: clicking the dialog itself must not close it, or selecting text or
   * pressing a button inside would dismiss the dialog under the reader.
   */
  it("does not close when the dialog's own surface is clicked", async () => {
    const onClose = vi.fn();

    render(
      <Dialog open title="Confirm" onClose={onClose}>
        <p>Body</p>
      </Dialog>
    );

    await userEvent.click(screen.getByRole("dialog"));
    await userEvent.click(screen.getByText("Body"));

    expect(onClose).not.toHaveBeenCalled();
  });

  it("leaves a control inside the dialog free to do its own work", async () => {
    const onClose = vi.fn();
    const onConfirm = vi.fn();

    render(
      <Dialog open title="Confirm" onClose={onClose}>
        <button type="button" onClick={onConfirm}>
          Delete
        </button>
      </Dialog>
    );

    await userEvent.click(screen.getByRole("button", { name: "Delete" }));

    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
  });

  /**
   * Milestone 55 reported this and pinned the defect rather than fixing it;
   * Milestone 56 fixes it, so the expectation is inverted here.
   */
  it("closes on Escape", async () => {
    const onClose = vi.fn();

    render(
      <Dialog open title="Confirm" onClose={onClose}>
        <button type="button">Inside</button>
      </Dialog>
    );

    await userEvent.keyboard("{Escape}");

    // Exactly once: a single keypress must not close through both the key
    // handler and whatever else might be listening.
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("ignores Escape while closed", async () => {
    const onClose = vi.fn();

    render(
      <Dialog open={false} title="Confirm" onClose={onClose}>
        <button type="button">Inside</button>
      </Dialog>
    );

    await userEvent.keyboard("{Escape}");

    expect(onClose).not.toHaveBeenCalled();
  });

  it("does not close on any other key", async () => {
    const onClose = vi.fn();

    render(
      <Dialog open title="Confirm" onClose={onClose}>
        <button type="button">Inside</button>
      </Dialog>
    );

    await userEvent.keyboard("{Enter}{ArrowDown}x");

    expect(onClose).not.toHaveBeenCalled();
  });
});

/**
 * `aria-modal="true"` tells assistive technology that the rest of the page is
 * inert. Through Milestone 55 that was a promise this component did not keep for
 * a keyboard user: focus never entered the dialog, Tab walked straight out of it
 * into the page behind, and closing left focus on whatever happened to be
 * focused before. These are the tests for the other half of that claim.
 */
describe("keyboard focus management", () => {
  it("focuses the first focusable element when it opens", () => {
    render(
      <Dialog open title="Confirm" onClose={noop}>
        <button type="button">First</button>
        <button type="button">Second</button>
      </Dialog>
    );

    expect(screen.getByRole("button", { name: "First" })).toHaveFocus();
  });

  it("skips a disabled control when choosing the initial focus", () => {
    render(
      <Dialog open title="Confirm" onClose={noop}>
        <button type="button" disabled>
          Disabled
        </button>
        <button type="button">Enabled</button>
      </Dialog>
    );

    expect(screen.getByRole("button", { name: "Enabled" })).toHaveFocus();
  });

  /**
   * The fallback, and the reason the container carries `tabIndex={-1}`. A
   * dialog with nothing focusable inside — a bare confirmation message — must
   * still take focus, or the reader stays behind the backdrop.
   */
  it("focuses the dialog itself when there is nothing focusable inside", () => {
    render(
      <Dialog open title="Notice" onClose={noop}>
        <p>Nothing to press.</p>
      </Dialog>
    );

    expect(screen.getByRole("dialog")).toHaveFocus();
  });

  /**
   * Only on open. `SnapshotDetailDrawer` renders the clicked row immediately and
   * then rerenders when its fetch lands; a focus call on every render would pull
   * focus back to the first control under a user who had already moved on.
   */
  it("does not re-steal focus when the open dialog rerenders", () => {
    const { rerender } = render(
      <Dialog open title="Confirm" onClose={noop}>
        <button type="button">First</button>
        <button type="button">Second</button>
      </Dialog>
    );

    const second = screen.getByRole("button", { name: "Second" });

    second.focus();

    rerender(
      <Dialog open title="Confirm · updated" onClose={noop}>
        <button type="button">First</button>
        <button type="button">Second</button>
      </Dialog>
    );

    expect(second).toHaveFocus();
  });

  it("wraps Tab from the last focusable element back to the first", async () => {
    render(
      <>
        <button type="button">Outside</button>
        <Dialog open title="Confirm" onClose={noop}>
          <button type="button">First</button>
          <button type="button">Last</button>
        </Dialog>
      </>
    );

    await userEvent.tab();

    expect(screen.getByRole("button", { name: "Last" })).toHaveFocus();

    await userEvent.tab();

    // Not "Outside": the trap is the whole point.
    expect(screen.getByRole("button", { name: "First" })).toHaveFocus();
  });

  it("wraps Shift+Tab from the first focusable element to the last", async () => {
    render(
      <>
        <button type="button">Outside</button>
        <Dialog open title="Confirm" onClose={noop}>
          <button type="button">First</button>
          <button type="button">Last</button>
        </Dialog>
      </>
    );

    await userEvent.tab({ shift: true });

    expect(screen.getByRole("button", { name: "Last" })).toHaveFocus();
  });

  it("keeps focus on the dialog when Tab is pressed with nothing focusable inside", async () => {
    render(
      <>
        <button type="button">Outside</button>
        <Dialog open title="Notice" onClose={noop}>
          <p>Nothing to press.</p>
        </Dialog>
      </>
    );

    await userEvent.tab();

    expect(screen.getByRole("dialog")).toHaveFocus();

    await userEvent.tab({ shift: true });

    expect(screen.getByRole("dialog")).toHaveFocus();
  });
});

/**
 * A harness that opens the dialog the way the dashboard does — from a control
 * that is still on the page — because focus restoration cannot be observed
 * without a real opener to restore to.
 */
const Opener = ({ keepOpener = true }: { keepOpener?: boolean }) => {
  const [open, setOpen] = useState(false);

  return (
    <>
      {keepOpener || !open ? (
        <button
          type="button"
          onClick={() => {
            setOpen(true);
          }}
        >
          Open
        </button>
      ) : null}

      <Dialog
        open={open}
        title="Confirm"
        onClose={() => {
          setOpen(false);
        }}
      >
        <button type="button">Inside</button>
      </Dialog>
    </>
  );
};

describe("focus restoration", () => {
  it("returns focus to the control that opened the dialog", async () => {
    render(<Opener />);

    const opener = screen.getByRole("button", { name: "Open" });

    await userEvent.click(opener);

    expect(screen.getByRole("button", { name: "Inside" })).toHaveFocus();

    await userEvent.keyboard("{Escape}");

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(opener).toHaveFocus();
  });

  /**
   * Deleting a row closes the confirmation *and* unmounts the button that
   * opened it, so the captured opener is routinely gone by the time the dialog
   * closes. Restoring to a detached node must be a no-op, not a throw.
   */
  it("does not throw when the opener was removed before the dialog closed", async () => {
    render(<Opener keepOpener={false} />);

    await userEvent.click(screen.getByRole("button", { name: "Open" }));

    expect(screen.queryByRole("button", { name: "Open" })).toBeNull();

    await userEvent.keyboard("{Escape}");

    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

/**
 * The dashboard mounts several dialogs at once — `ConversationActions` renders
 * a rename dialog and a delete confirmation per row — so nothing here may be
 * kept in module scope. A shared trap would let one row's dialog govern
 * another's focus and Escape.
 */
describe("two dialogs on one page", () => {
  it("traps Tab inside the dialog that holds focus, not the other one", async () => {
    render(
      <>
        <Dialog open title="First" onClose={noop}>
          <button type="button">First A</button>
          <button type="button">First B</button>
        </Dialog>
        <Dialog open title="Second" onClose={noop}>
          <button type="button">Second A</button>
          <button type="button">Second B</button>
        </Dialog>
      </>
    );

    // The later dialog's mount effect runs last, so it is the one holding focus.
    expect(screen.getByRole("button", { name: "Second A" })).toHaveFocus();

    await userEvent.tab();

    expect(screen.getByRole("button", { name: "Second B" })).toHaveFocus();

    await userEvent.tab();

    expect(screen.getByRole("button", { name: "Second A" })).toHaveFocus();
  });

  it("closes only the dialog that holds focus on Escape", async () => {
    const closeFirst = vi.fn();
    const closeSecond = vi.fn();

    render(
      <>
        <Dialog open title="First" onClose={closeFirst}>
          <button type="button">First A</button>
        </Dialog>
        <Dialog open title="Second" onClose={closeSecond}>
          <button type="button">Second A</button>
        </Dialog>
      </>
    );

    await userEvent.keyboard("{Escape}");

    expect(closeSecond).toHaveBeenCalledTimes(1);
    expect(closeFirst).not.toHaveBeenCalled();
  });
});

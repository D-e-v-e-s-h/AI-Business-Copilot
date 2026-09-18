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
   * **Recorded, not endorsed — and reported rather than fixed.**
   *
   * `Dialog` implements no Escape handler and no focus management: it does not
   * move focus into itself when it opens, does not trap Tab inside itself, and
   * does not restore focus to the control that opened it. `aria-modal="true"`
   * tells assistive technology that the rest of the page is inert, which is a
   * promise the component does not currently keep for a keyboard user.
   *
   * Adding any of that is a behaviour change and Milestone 55 excludes product
   * changes, so these tests pin what ships today. They are written to fail loudly
   * if the behaviour is added, so whoever adds it is pointed straight at the
   * expectations that need updating.
   */
  it("does not close on Escape (no key handler is implemented)", async () => {
    const onClose = vi.fn();

    render(
      <Dialog open title="Confirm" onClose={onClose}>
        <button type="button">Inside</button>
      </Dialog>
    );

    await userEvent.keyboard("{Escape}");

    expect(onClose).not.toHaveBeenCalled();
  });

  it("does not move focus into itself when it opens (no focus management is implemented)", () => {
    render(
      <Dialog open title="Confirm" onClose={noop}>
        <button type="button">Inside</button>
      </Dialog>
    );

    // Focus stays wherever it was — on the body, in this test.
    expect(document.activeElement).toBe(document.body);
    expect(screen.getByRole("button", { name: "Inside" })).not.toHaveFocus();
  });
});

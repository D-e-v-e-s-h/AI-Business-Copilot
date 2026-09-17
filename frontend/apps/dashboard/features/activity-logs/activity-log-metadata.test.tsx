import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { ActivityLogMetadataCell } from "./activity-log-metadata";

/**
 * The per-row metadata disclosure.
 *
 * Milestone 50's review caught two accessibility defects here: the control's
 * `aria-label` omitted the visible `(N)` count, which breaks label-in-name for
 * anyone driving the page by speech, and the key/value rows used a wrapper
 * `div` inside the `<dl>` grid instead of a keyed Fragment, which broke the
 * two-column alignment. Both are pinned below.
 *
 * No providers: this component takes props and holds one boolean. Wrapping it
 * in a query client would test the harness rather than the disclosure.
 */

const LABEL = "CREATE INTEGRATION app_1";

describe("with metadata", () => {
  const metadata = { applicationName: "Shop", toolCount: 12 };

  it("starts collapsed, with the region not rendered", () => {
    render(<ActivityLogMetadataCell metadata={metadata} label={LABEL} />);

    const control = screen.getByRole("button");

    expect(control).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("definition")).not.toBeInTheDocument();
  });

  it("names itself with the visible text first, so speech input can activate it", () => {
    render(<ActivityLogMetadataCell metadata={metadata} label={LABEL} />);

    const control = screen.getByRole("button");

    // The visible text is "Show details (2)"; the accessible name has to start
    // with it, count included, or saying what you can read does not work.
    expect(control).toHaveTextContent("Show details (2)");
    expect(control).toHaveAccessibleName(`Show details (2) for ${LABEL}`);
  });

  it("points aria-controls at the region it actually opens", async () => {
    render(<ActivityLogMetadataCell metadata={metadata} label={LABEL} />);

    const control = screen.getByRole("button");
    const regionId = control.getAttribute("aria-controls");

    expect(regionId).not.toBeNull();

    await userEvent.click(control);

    expect(control).toHaveAttribute("aria-expanded", "true");
    expect(document.getElementById(regionId!)).toBeInTheDocument();
  });

  it("renames itself when expanded", async () => {
    render(<ActivityLogMetadataCell metadata={metadata} label={LABEL} />);

    await userEvent.click(screen.getByRole("button"));

    expect(screen.getByRole("button")).toHaveAccessibleName(`Hide details for ${LABEL}`);
  });

  it("puts each dt and dd directly in the grid, with no wrapper between them", async () => {
    render(<ActivityLogMetadataCell metadata={metadata} label={LABEL} />);

    await userEvent.click(screen.getByRole("button"));

    const list = document.querySelector("dl");

    expect(list).not.toBeNull();
    // A wrapper element here would take the grid slot and break the alignment
    // of both columns across every row.
    for (const child of [...list!.children]) {
      expect(["DT", "DD"]).toContain(child.tagName);
    }
    expect(list!.children).toHaveLength(4);
  });

  it("gives each row a unique id per row, so two rows do not share a region", () => {
    render(
      <>
        <ActivityLogMetadataCell metadata={metadata} label="row one" />
        <ActivityLogMetadataCell metadata={metadata} label="row two" />
      </>
    );

    const [first, second] = screen.getAllByRole("button");

    expect(first!.getAttribute("aria-controls")).not.toBe(second!.getAttribute("aria-controls"));
  });
});

describe("the values", () => {
  it("renders them as plain text, never as markup", async () => {
    render(
      <ActivityLogMetadataCell
        metadata={{ note: "<img src=x onerror=alert(1)>", path: "**not bold**" }}
        label={LABEL}
      />
    );

    await userEvent.click(screen.getByRole("button"));

    // The Milestone 45 rule: backend strings are text, not HTML and not Markdown.
    expect(screen.getByText("<img src=x onerror=alert(1)>")).toBeInTheDocument();
    expect(screen.getByText("**not bold**")).toBeInTheDocument();
    expect(document.querySelector("img")).toBeNull();
  });

  it("joins an array and dashes an empty one", async () => {
    render(<ActivityLogMetadataCell metadata={{ tools: ["a", "b"], none: [] }} label={LABEL} />);

    await userEvent.click(screen.getByRole("button"));

    expect(screen.getByText("a, b")).toBeInTheDocument();
    expect(screen.getByText("—")).toBeInTheDocument();
  });

  it("dashes a null rather than writing the word 'null'", async () => {
    render(<ActivityLogMetadataCell metadata={{ reason: null }} label={LABEL} />);

    await userEvent.click(screen.getByRole("button"));

    expect(screen.getByText("—")).toBeInTheDocument();
    expect(screen.queryByText("null")).not.toBeInTheDocument();
  });

  it("shows a boolean and a number as themselves", async () => {
    render(<ActivityLogMetadataCell metadata={{ injected: false, count: 0 }} label={LABEL} />);

    await userEvent.click(screen.getByRole("button"));

    expect(screen.getByText("false")).toBeInTheDocument();
    expect(screen.getByText("0")).toBeInTheDocument();
  });
});

describe("without metadata", () => {
  it("shows a dash and no control at all", () => {
    render(<ActivityLogMetadataCell metadata={{}} label={LABEL} />);

    // A disclosure that opens onto nothing is worse than the dash that says
    // there is nothing.
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(screen.getByText("—")).toBeInTheDocument();
  });
});

import { describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { Badge } from "./badge";
import { Button } from "./button";
import { Card } from "./card";
import { Input } from "./input";
import { Table } from "./table";

/**
 * The five remaining components the architecture names, beside `Dialog`.
 *
 * These are small, and the suite is deliberately about their *semantics* rather
 * than their appearance: what role each exposes, what name it carries, whether a
 * disabled control is genuinely inert, and whether the props a consumer passes
 * reach the DOM. Everything here is inline-styled from `tokens.ts`, and jsdom has
 * no cascade — asserting colours would assert the token file back to itself.
 */

describe("Button", () => {
  it("exposes the button role, named by its content", () => {
    render(<Button>Save changes</Button>);

    expect(screen.getByRole("button", { name: "Save changes" })).toBeInTheDocument();
  });

  /**
   * `type="button"` by default rather than the HTML default of `submit`, so a
   * button dropped into a form does not submit it by accident — while a consumer
   * that wants a submit button can still say so, because `type` arrives through
   * the spread and overrides the default.
   */
  it("defaults to type=button and lets a consumer override it", () => {
    render(
      <>
        <Button>Default</Button>
        <Button type="submit">Submit</Button>
      </>
    );

    expect(screen.getByRole("button", { name: "Default" })).toHaveAttribute("type", "button");
    expect(screen.getByRole("button", { name: "Submit" })).toHaveAttribute("type", "submit");
  });

  it("calls its handler when pressed", async () => {
    const onClick = vi.fn();

    render(<Button onClick={onClick}>Press</Button>);

    await userEvent.click(screen.getByRole("button", { name: "Press" }));

    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("is genuinely inert when disabled, not merely styled as such", async () => {
    const onClick = vi.fn();

    render(
      <Button disabled onClick={onClick}>
        Press
      </Button>
    );

    const button = screen.getByRole("button", { name: "Press" });

    expect(button).toBeDisabled();

    await userEvent.click(button);

    expect(onClick).not.toHaveBeenCalled();
  });

  it("carries an accessible name given by aria-label when it has no text", () => {
    render(<Button aria-label="Close panel">×</Button>);

    expect(screen.getByRole("button", { name: "Close panel" })).toBeInTheDocument();
  });

  it("renders every variant as the same button role", () => {
    render(
      <>
        <Button variant="primary">Primary</Button>
        <Button variant="secondary">Secondary</Button>
        <Button variant="ghost">Ghost</Button>
      </>
    );

    expect(screen.getAllByRole("button")).toHaveLength(3);
  });
});

describe("Input", () => {
  /**
   * `Input` takes no `label` prop and deliberately does not invent one: the
   * label belongs to the feature that knows what the field means. What the
   * component owes is that both ways of associating one actually work, which is
   * what these two tests pin.
   */
  it("associates with an external label through htmlFor/id", () => {
    render(
      <>
        <label htmlFor="company">Company name</label>
        <Input id="company" />
      </>
    );

    expect(screen.getByLabelText("Company name")).toBeInTheDocument();
  });

  it("accepts an aria-label for a field with no visible label", () => {
    render(<Input aria-label="Search reports" />);

    expect(screen.getByRole("textbox", { name: "Search reports" })).toBeInTheDocument();
  });

  it("is inert when disabled", async () => {
    render(<Input aria-label="Company name" disabled />);

    const field = screen.getByRole("textbox", { name: "Company name" });

    expect(field).toBeDisabled();

    await userEvent.type(field, "anything");

    expect(field).toHaveValue("");
  });

  it("forwards value and change through to the consumer", async () => {
    const onChange = vi.fn();

    render(<Input aria-label="Company name" defaultValue="Acme" onChange={onChange} />);

    const field = screen.getByRole("textbox", { name: "Company name" });

    expect(field).toHaveValue("Acme");

    await userEvent.type(field, "!");

    expect(onChange).toHaveBeenCalled();
    expect(field).toHaveValue("Acme!");
  });

  it("carries through the input type a consumer asks for", () => {
    render(<Input aria-label="Report date" type="date" />);

    // `type=date` has no textbox role, so this is queried by label.
    expect(screen.getByLabelText("Report date")).toHaveAttribute("type", "date");
  });
});

describe("Badge", () => {
  it("renders its content as text", () => {
    render(<Badge>ACTIVE</Badge>);

    expect(screen.getByText("ACTIVE")).toBeInTheDocument();
  });

  /**
   * A badge is a label, not a status region: it carries no role and no live
   * announcement, so a status that changes is announced by whatever owns it
   * rather than by every badge on the page at once.
   */
  it("adds no role or live-region semantics of its own", () => {
    const { container } = render(<Badge tone="danger">FAILED</Badge>);

    const badge = screen.getByText("FAILED");

    expect(badge).not.toHaveAttribute("role");
    expect(badge).not.toHaveAttribute("aria-live");
    expect(container.querySelector("span")).toBe(badge);
  });

  it("renders each tone with the same semantics", () => {
    render(
      <>
        <Badge>Neutral</Badge>
        <Badge tone="success">Success</Badge>
        <Badge tone="danger">Danger</Badge>
      </>
    );

    for (const label of ["Neutral", "Success", "Danger"]) {
      expect(screen.getByText(label).tagName).toBe("SPAN");
    }
  });
});

describe("Card", () => {
  it("renders its title as a heading, so a page of cards has an outline", () => {
    render(<Card title="Applications" />);

    expect(screen.getByRole("heading", { name: "Applications" })).toBeInTheDocument();
  });

  it("renders as a region-forming section element", () => {
    const { container } = render(<Card title="Applications" />);

    expect(container.querySelector("section")).not.toBeNull();
  });

  it("renders description and children alongside the title", () => {
    render(
      <Card title="Reports" description="Generated daily.">
        <p>Body content</p>
      </Card>
    );

    expect(screen.getByRole("heading", { name: "Reports" })).toBeInTheDocument();
    expect(screen.getByText("Generated daily.")).toBeInTheDocument();
    expect(screen.getByText("Body content")).toBeInTheDocument();
  });

  /**
   * Each part is independent: a card with only children is the placeholder shape
   * the dashboard uses, and it must not render an empty heading.
   */
  it("omits the parts it was not given", () => {
    const { container } = render(
      <Card>
        <span>Only children</span>
      </Card>
    );

    expect(screen.queryByRole("heading")).toBeNull();
    // The description is the only `p` this component renders, so its absence is
    // the assertion. The child above is a `span` deliberately: a `p` child would
    // match this query and the test would pass whatever `Card` did.
    expect(container.querySelector("p")).toBeNull();
    expect(screen.getByText("Only children")).toBeInTheDocument();
  });
});

describe("Table", () => {
  interface Row {
    id: string;
    name: string;
    status: string;
  }

  const columns = [
    { key: "name", header: "Name", render: (row: Row) => row.name },
    { key: "status", header: "Status", render: (row: Row) => row.status }
  ];

  const rows: Row[] = [
    { id: "1", name: "Shop", status: "ACTIVE" },
    { id: "2", name: "CRM", status: "PENDING" }
  ];

  const rowKey = (row: Row): string => row.id;

  it("exposes table, row, columnheader and cell semantics", () => {
    render(<Table columns={columns} rows={rows} rowKey={rowKey} />);

    const table = screen.getByRole("table");

    expect(within(table).getAllByRole("columnheader").map((cell) => cell.textContent)).toEqual(["Name", "Status"]);
    // Two body rows plus the header row.
    expect(within(table).getAllByRole("row")).toHaveLength(3);
    expect(within(table).getAllByRole("cell")).toHaveLength(4);
  });

  it("renders each row through its column renderers", () => {
    render(<Table columns={columns} rows={rows} rowKey={rowKey} />);

    expect(screen.getByRole("cell", { name: "Shop" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "PENDING" })).toBeInTheDocument();
  });

  it("renders a column header as a columnheader even when it is an element", () => {
    render(
      <Table
        columns={[{ key: "name", header: <span>Application</span>, render: (row: Row) => row.name }]}
        rows={rows}
        rowKey={rowKey}
      />
    );

    expect(screen.getByRole("columnheader", { name: "Application" })).toBeInTheDocument();
  });

  /**
   * An empty listing renders a sentence rather than an empty table. A table with
   * headers and no rows reads to a screen-reader user as a table that failed to
   * load; a sentence says what is actually true.
   */
  it("renders a message instead of an empty table when there are no rows", () => {
    render(<Table columns={columns} rows={[]} rowKey={rowKey} />);

    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.getByText("No data.")).toBeInTheDocument();
  });

  it("lets the caller replace the empty message", () => {
    render(<Table columns={columns} rows={[]} rowKey={rowKey} emptyMessage="No applications yet." />);

    expect(screen.getByText("No applications yet.")).toBeInTheDocument();
    expect(screen.queryByText("No data.")).toBeNull();
  });

  it("keys rows by the caller's key rather than by index", () => {
    const { rerender } = render(<Table columns={columns} rows={rows} rowKey={rowKey} />);

    // Reversing the data must reorder the rendered rows; a table keyed by index
    // would reuse the wrong row instances and could show stale content.
    rerender(<Table columns={columns} rows={[...rows].reverse()} rowKey={rowKey} />);

    const [, firstBodyRow] = screen.getAllByRole("row");

    expect(within(firstBodyRow).getByRole("cell", { name: "CRM" })).toBeInTheDocument();
  });
});

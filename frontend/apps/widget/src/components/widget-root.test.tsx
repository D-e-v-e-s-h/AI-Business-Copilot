/**
 * @vitest-environment jsdom
 */

import { describe, expect, it } from "vitest";
import userEvent from "@testing-library/user-event";

import { aConfig, attachedShadowRoots, initWidget, stubNoNetwork, widget } from "../../test/dom";
import {
  DEFAULT_GREETING,
  DEFAULT_LAUNCHER_LABEL,
  DEFAULT_PLACEHOLDER,
  DEFAULT_TITLE
} from "../types";

/**
 * The floating launcher and the chat panel — "Floating chat launcher" and "Chat
 * interface" from the architecture's EMBEDDABLE WIDGET box — and the Milestone
 * 45 presentation options that let a customer name them.
 *
 * Every option is asserted through `init`, because the defaulting in
 * `resolveWidgetConfig` and the rendering in `WidgetRoot` are two halves of one
 * promise: a customer who passes `title` sees it, and a customer who passes
 * nothing sees something sensible rather than `undefined`.
 */

/** The panel is present only while open, so its heading is the test for "open". */
const panelIsOpen = (title: string = DEFAULT_TITLE): boolean =>
  widget().queryByRole("heading", { name: title }) !== null;

describe("launcher", () => {
  it("starts closed, with the panel not rendered at all", () => {
    stubNoNetwork();
    initWidget();

    expect(panelIsOpen()).toBe(false);
    expect(widget().queryByRole("textbox", { name: "Message" })).toBeNull();
  });

  it("opens the panel when the launcher is pressed", async () => {
    stubNoNetwork();
    initWidget();

    await userEvent.click(widget().getByRole("button", { name: `Open ${DEFAULT_LAUNCHER_LABEL}` }));

    expect(panelIsOpen()).toBe(true);
  });

  it("closes the panel when the launcher is pressed again", async () => {
    stubNoNetwork();
    initWidget();

    const launcher = (): HTMLElement => widget().getByRole("button", { name: new RegExp(DEFAULT_LAUNCHER_LABEL) });

    await userEvent.click(launcher());
    expect(panelIsOpen()).toBe(true);

    await userEvent.click(launcher());
    expect(panelIsOpen()).toBe(false);
  });

  it("closes the panel from the panel's own close action", async () => {
    stubNoNetwork();
    initWidget(aConfig({ defaultOpen: true }));

    expect(panelIsOpen()).toBe(true);

    await userEvent.click(widget().getByRole("button", { name: "Close" }));

    expect(panelIsOpen()).toBe(false);
  });

  /**
   * The launcher's accessible name states what pressing it will do, and it has
   * to change with the state or a screen reader announces "Open" on a control
   * that closes.
   */
  it("announces the action it performs, and tracks the panel with aria-expanded", async () => {
    stubNoNetwork();
    initWidget(aConfig({ launcherLabel: "Shop assistant" }));

    const closed = widget().getByRole("button", { name: "Open Shop assistant" });

    expect(closed).toHaveAttribute("aria-expanded", "false");

    await userEvent.click(closed);

    const open = widget().getByRole("button", { name: "Close Shop assistant" });

    expect(open).toHaveAttribute("aria-expanded", "true");
  });
});

describe("defaultOpen", () => {
  it("mounts with the panel already open", () => {
    stubNoNetwork();
    initWidget(aConfig({ defaultOpen: true }));

    expect(panelIsOpen()).toBe(true);
  });

  it("defaults to closed when it is not supplied", () => {
    stubNoNetwork();
    initWidget();

    expect(panelIsOpen()).toBe(false);
  });

  /**
   * `defaultOpen` is the *initial* state, not a lock: a reader who closes the
   * panel keeps it closed. Worth pinning because the natural regression — wiring
   * the config straight to the rendered state rather than to `useState`'s
   * initial value — would reopen it on the next render and could not be seen
   * without an interaction.
   */
  it("does not reopen the panel after the reader closes it", async () => {
    stubNoNetwork();
    initWidget(aConfig({ defaultOpen: true }));

    await userEvent.click(widget().getByRole("button", { name: "Close" }));

    expect(panelIsOpen()).toBe(false);
  });
});

describe("presentation options", () => {
  it("renders the supplied title, greeting and composer placeholder", () => {
    stubNoNetwork();
    initWidget(
      aConfig({
        defaultOpen: true,
        title: "Orders assistant",
        greeting: "Ask me about a delivery.",
        placeholder: "Type your question"
      })
    );

    expect(widget().getByRole("heading", { name: "Orders assistant" })).toBeInTheDocument();
    expect(widget().getByText("Ask me about a delivery.")).toBeInTheDocument();
    expect(widget().getByRole("textbox", { name: "Message" })).toHaveAttribute("placeholder", "Type your question");
  });

  it("falls back to its own defaults when nothing is supplied", () => {
    stubNoNetwork();
    initWidget(aConfig({ defaultOpen: true }));

    expect(widget().getByRole("heading", { name: DEFAULT_TITLE })).toBeInTheDocument();
    expect(widget().getByText(DEFAULT_GREETING)).toBeInTheDocument();
    expect(widget().getByRole("textbox", { name: "Message" })).toHaveAttribute("placeholder", DEFAULT_PLACEHOLDER);
    // Open, because `defaultOpen` is set above - so the launcher offers the
    // closing action, under the same default label.
    expect(widget().getByRole("button", { name: `Close ${DEFAULT_LAUNCHER_LABEL}` })).toBeInTheDocument();
  });

  /**
   * An empty greeting is a legitimate choice rather than a missing value —
   * `resolveWidgetConfig` only type-checks these, and `MessageList` renders the
   * greeting paragraph only when it is non-empty. A host that wants an empty
   * transcript gets one.
   */
  it("renders no greeting paragraph when the greeting is empty", () => {
    stubNoNetwork();
    initWidget(aConfig({ defaultOpen: true, greeting: "" }));

    expect(widget().queryByText(DEFAULT_GREETING)).toBeNull();

    // Not `toBeEmptyDOMElement`: `MessageList` always renders the scroll anchor
    // it follows the newest turn with, so the transcript holds one empty div
    // even with nothing to show. What must be absent is the greeting paragraph.
    expect(widget().getByRole("log").querySelector("p")).toBeNull();
  });

  it("uses the launcher label as the launcher's tooltip as well as its name", () => {
    stubNoNetwork();
    initWidget(aConfig({ launcherLabel: "Help" }));

    expect(widget().getByRole("button", { name: "Open Help" })).toHaveAttribute("title", "Help");
  });

  it("applies the configured primary colour to the launcher", () => {
    stubNoNetwork();
    initWidget(aConfig({ theme: { primaryColor: "rgb(1, 2, 3)" } }));

    expect(widget().getByRole("button", { name: /AI Assistant/ })).toHaveStyle({ background: "rgb(1, 2, 3)" });
  });
});

/**
 * `position` is inline style on the widget's outermost element, which jsdom does
 * report — so this is structural rather than visual, and it is the whole of what
 * the option does: `WidgetRoot` picks a `left`/`right` offset and the matching
 * `alignItems`, and nothing else in the widget reads it.
 */
describe("position", () => {
  const frame = (): HTMLElement => {
    const mountPoint = attachedShadowRoots().at(-1)?.firstElementChild;
    const positioned = mountPoint?.firstElementChild;

    if (!(positioned instanceof HTMLElement)) {
      throw new Error("The widget rendered no positioned frame.");
    }

    return positioned;
  };

  it("anchors bottom-right by default", () => {
    stubNoNetwork();
    initWidget();

    expect(frame().style.right).toBe("24px");
    expect(frame().style.left).toBe("");
    expect(frame().style.alignItems).toBe("flex-end");
  });

  it("anchors bottom-left when asked", () => {
    stubNoNetwork();
    initWidget(aConfig({ position: "bottom-left" }));

    expect(frame().style.left).toBe("24px");
    expect(frame().style.right).toBe("");
    expect(frame().style.alignItems).toBe("flex-start");
  });

  it("stays pinned to the bottom in both corners", () => {
    stubNoNetwork();
    initWidget(aConfig({ position: "bottom-left" }));

    expect(frame().style.position).toBe("fixed");
    expect(frame().style.bottom).toBe("24px");
  });
});

/**
 * `locale` is carried to the DOM as `lang` on the widget's own subtree rather
 * than being used for translation — the widget ships no message catalogue, and
 * this milestone does not add one. What it buys is real: a screen reader
 * pronounces the panel in the declared language.
 */
describe("locale", () => {
  const frameLang = (): string | null => {
    const mountPoint = attachedShadowRoots().at(-1)?.firstElementChild;

    return mountPoint?.firstElementChild?.getAttribute("lang") ?? null;
  };

  it("declares the configured locale on the widget subtree", () => {
    stubNoNetwork();
    initWidget(aConfig({ locale: "fr" }));

    expect(frameLang()).toBe("fr");
  });

  it("declares en by default", () => {
    stubNoNetwork();
    initWidget();

    expect(frameLang()).toBe("en");
  });
});

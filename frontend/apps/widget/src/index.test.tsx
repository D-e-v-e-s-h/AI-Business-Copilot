/**
 * @vitest-environment jsdom
 */

import { describe, expect, it } from "vitest";

import {
  aConfig,
  attachedShadowRoots,
  destroyWidget,
  expectInitToThrow,
  hostElement,
  hostElements,
  initWidget,
  stubNoNetwork,
  widget
} from "../test/dom";
import { init } from "./index";
import { HOST_ELEMENT_ID } from "./bootstrap/create-host";

/**
 * `AIBusinessCopilot.init(config)` — the widget's entire public API
 * (Architecture_Design.excalidraw, "PUBLIC API"), and the Shadow DOM isolation
 * the architecture gives as the reason the widget can be dropped into a page it
 * does not control.
 *
 * Driven through `init` rather than by mounting `WidgetRoot`, because `init` is
 * the only thing a customer calls and the host element, the shadow root and the
 * React root are all things it owns.
 */

describe("init validates its configuration", () => {
  /**
   * Every case here throws from `resolveWidgetConfig` *before* anything is
   * appended to the page. That ordering is the point: a customer who calls
   * `init` wrongly gets an exception in their own console, not a half-built
   * widget sitting in their DOM.
   */
  const rejected: Array<[string, unknown, string | RegExp]> = [
    ["no configuration object", undefined, /requires a configuration object/],
    ["null", null, /requires a configuration object/],
    ["a missing applicationId", { tokenProvider: async () => "t" }, /non-empty applicationId/],
    ["a blank applicationId", { applicationId: "   ", tokenProvider: async () => "t" }, /non-empty applicationId/],
    ["a missing tokenProvider", { applicationId: "app_1" }, /requires a tokenProvider function/],
    [
      "a tokenProvider that is not a function",
      { applicationId: "app_1", tokenProvider: "a-raw-token" },
      /requires a tokenProvider function/
    ],
    [
      "an unsupported position",
      { applicationId: "app_1", tokenProvider: async () => "t", position: "top-left" },
      /position must be/
    ],
    [
      "a non-string title",
      { applicationId: "app_1", tokenProvider: async () => "t", title: 42 },
      /title must be a string/
    ],
    [
      "a non-boolean defaultOpen",
      { applicationId: "app_1", tokenProvider: async () => "t", defaultOpen: "yes" },
      /defaultOpen must be a boolean/
    ]
  ];

  it.each(rejected)("rejects %s", (_name, config, message) => {
    expect(() => {
      // The whole point is passing what a customer might pass, which is why the
      // cast is here rather than a type-correct object that could not fail.
      init(config as never);
    }).toThrow(message);

    expect(hostElement()).toBeNull();
  });

  it("names the customer's own application as the owner of authentication", () => {
    // The message is the contract: the Copilot has no login, so a host that
    // forgot `tokenProvider` has to be told whose job the token is.
    expect(() => {
      init({ applicationId: "app_1" } as never);
    }).toThrow(/your application authenticates the user and returns its own JWT/i);
  });
});

describe("init creates exactly one host element", () => {
  it("appends a single host to the page", () => {
    stubNoNetwork();
    initWidget();

    expect(hostElements()).toHaveLength(1);
    expect(hostElement()?.id).toBe(HOST_ELEMENT_ID);
    expect(hostElement()?.parentElement).toBe(document.body);
  });

  /**
   * A customer SPA re-runs `init` on navigation. The second call must replace
   * the first rather than stack a second launcher onto the page — which is what
   * `init`'s own `destroy()` call is for, and what a customer would see
   * immediately if it regressed.
   */
  it("replaces the previous widget rather than stacking a second one", () => {
    stubNoNetwork();

    initWidget(aConfig({ title: "First" }));
    initWidget(aConfig({ title: "Second", defaultOpen: true }));

    expect(hostElements()).toHaveLength(1);
    expect(widget().getByRole("heading", { name: "Second" })).toBeInTheDocument();
  });

  it("is idempotent across repeated initialisation", () => {
    stubNoNetwork();

    for (let attempt = 0; attempt < 4; attempt += 1) {
      initWidget();
    }

    expect(hostElements()).toHaveLength(1);
  });

  it("destroy removes the host from the page", () => {
    stubNoNetwork();

    const instance = initWidget();

    expect(hostElement()).not.toBeNull();

    destroyWidget(instance);

    expect(hostElement()).toBeNull();
  });

  /**
   * `init` throwing must not leave the previous widget half-removed. The order
   * inside `init` is destroy-then-resolve, so a rejected second call takes the
   * first widget down with it — a customer who re-initialises wrongly ends up
   * with no widget and an exception, rather than a live widget they can no
   * longer address.
   *
   * Recorded rather than asserted as desirable: it is what the shipped code
   * does, and changing it would be a behaviour change this milestone excludes.
   */
  it("leaves no host behind when a re-initialisation is rejected", () => {
    stubNoNetwork();
    initWidget();

    expectInitToThrow({ applicationId: "" }, /non-empty applicationId/);

    expect(hostElements()).toHaveLength(0);
  });
});

describe("shadow DOM isolation", () => {
  it("attaches a closed shadow root to the host", () => {
    stubNoNetwork();
    initWidget();

    expect(attachedShadowRoots()).toHaveLength(1);

    // Closed, so the customer's scripts cannot reach in through the host. This
    // is the property the architecture asks for; the suite reaches the root by
    // intercepting `attachShadow`, not through this null.
    expect(hostElement()?.shadowRoot).toBeNull();
  });

  it("renders the widget inside the shadow root and not into the page", () => {
    stubNoNetwork();
    initWidget(aConfig({ defaultOpen: true, title: "Support" }));

    expect(widget().getByRole("heading", { name: "Support" })).toBeInTheDocument();

    // The same heading must not be reachable from the document: if it were, the
    // widget would be in the customer's page and their CSS would style it.
    const pageHeadings = Array.from(document.querySelectorAll("h1, h2, h3")).map((node) => node.textContent);

    expect(pageHeadings).not.toContain("Support");
  });

  /**
   * jsdom implements the Shadow DOM tree but does **not** implement style
   * scoping — it has no cascade that stops at a shadow boundary, so "the
   * customer's `h2 { display: none }` does not hide the widget's heading" is not
   * something this environment can answer. Asserting it here would be asserting
   * jsdom's missing cascade, and would pass just as happily if the widget
   * rendered in the open page.
   *
   * What *is* structural, and is what actually produces the isolation, is
   * asserted instead: the widget's nodes are inside a shadow root rather than in
   * the document, and its styles travel on the elements themselves rather than
   * through a document-level stylesheet that a customer page could override or
   * fail to load.
   */
  it("carries its styling inside the shadow root rather than through the page", () => {
    stubNoNetwork();
    initWidget(aConfig({ defaultOpen: true }));

    const root = attachedShadowRoots()[0];
    const launcher = widget().getByRole("button", { name: /AI Assistant/ });

    expect(root.contains(launcher)).toBe(true);
    expect(document.body.contains(launcher)).toBe(false);

    // Inline styles, so nothing depends on a stylesheet reaching inside.
    expect(launcher.getAttribute("style")).toMatch(/border-radius/);

    // And no stylesheet is added to the customer's page on the widget's behalf.
    expect(document.head.querySelectorAll("style, link[rel=stylesheet]")).toHaveLength(0);
  });

  it("resets inherited properties on the host so the page cannot lay it out", () => {
    stubNoNetwork();
    initWidget();

    const host = hostElement();

    // `all: initial` is what stops a customer's `* { line-height: 3 }` leaking
    // in; `position: fixed` keeps the host itself out of their flow.
    expect(host?.style.all).toBe("initial");
    expect(host?.style.position).toBe("fixed");
  });
});

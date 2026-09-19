import "@testing-library/jest-dom/vitest";

import { act, cleanup, fireEvent, within, type queries, type BoundFunctions } from "@testing-library/react";
import { afterEach, beforeEach, expect, vi } from "vitest";
import type { SendMessageResult } from "@copilot/types";

import { HOST_ELEMENT_ID } from "../src/bootstrap/create-host";
import { init } from "../src/index";
import type { WidgetConfig, WidgetInstance } from "../src/types";

/**
 * The DOM harness for the widget's jsdom suites (Milestone 55).
 *
 * This is **not** a Vitest `setupFiles` entry, and that is deliberate. The three
 * suites written before this milestone — `describe-error`, `widget-chat-state`
 * and `resolve-config` — run under the `node` environment and test pure
 * functions; a global setup file would make them build a DOM they do not use and
 * would change what they see. Each jsdom file opts in instead, with a
 * `@vitest-environment jsdom` docblock and an import of this module, whose side
 * effects register the matchers and the per-test hooks below.
 *
 * `init()` is the widget's whole public surface, so the tests drive that rather
 * than mounting `WidgetRoot` directly. Everything awkward about doing so lives
 * here.
 */

/* -------------------------------------------------------------------------- */
/* React's act environment                                                     */
/* -------------------------------------------------------------------------- */

/**
 * `init()` calls `createRoot().render()` itself rather than going through
 * Testing Library's `render`, so nothing else sets this. Without it React 19
 * warns that an update was not wrapped in `act` and flushes on its own schedule,
 * which makes assertions race the render they are about.
 *
 * The tests still wrap each `init()` in `act` — see `initWidget` below — and
 * this is what makes that wrapper effective.
 */
declare global {
  // eslint-disable-next-line no-var
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

/* -------------------------------------------------------------------------- */
/* Shadow DOM access                                                           */
/* -------------------------------------------------------------------------- */

/**
 * Every `ShadowRoot` attached during the current test, in order.
 *
 * `create-host.ts` attaches with `mode: "closed"` — the point of which is that a
 * customer's scripts cannot reach the widget through `hostElement.shadowRoot`,
 * which is `null` from outside. A test is outside too, so there is no way to
 * query the widget's UI without intercepting the root at the moment it is
 * created.
 *
 * Patching the prototype is the least invasive way to do that: `mode: "closed"`
 * stays exactly as it ships, no production code learns it is under test, and the
 * original method is restored after every test.
 */
const shadowRoots: ShadowRoot[] = [];

let originalAttachShadow: typeof Element.prototype.attachShadow | null = null;

beforeEach(() => {
  shadowRoots.length = 0;

  originalAttachShadow = Element.prototype.attachShadow;

  Element.prototype.attachShadow = function attachShadow(this: Element, init: ShadowRootInit): ShadowRoot {
    const root = (originalAttachShadow as typeof Element.prototype.attachShadow).call(this, init);

    shadowRoots.push(root);

    return root;
  };

  /**
   * jsdom implements no scrolling at all, so `Element.prototype.scrollIntoView`
   * is `undefined` — and `MessageList` calls it in an effect after every turn.
   * Left alone, the first message throws `scrollIntoView is not a function` from
   * inside a React effect, which surfaces as a render failure rather than as the
   * missing browser API it is.
   *
   * A no-op is the honest shim: the behaviour it stands in for is "the newest
   * turn is scrolled into view", and jsdom has no layout, no viewport and no
   * scroll position, so there is nothing a test could assert about it either
   * way. The suites below assert that the turn is *in the transcript*, which is
   * the part that does not depend on layout.
   */
  if (typeof Element.prototype.scrollIntoView !== "function") {
    Element.prototype.scrollIntoView = function scrollIntoView(): void {
      /* jsdom has no layout; nothing to do. */
    };
  }
});

afterEach(() => {
  cleanup();

  if (originalAttachShadow !== null) {
    Element.prototype.attachShadow = originalAttachShadow;
    originalAttachShadow = null;
  }

  // `init()` appends to `document.body` and only `destroy()` removes it, so a
  // test that never destroys would leave its host for the next one to find.
  document.getElementById(HOST_ELEMENT_ID)?.remove();

  vi.unstubAllGlobals();
});

/** The host element `init()` appended, or `null` when none was created. */
export const hostElement = (): HTMLElement | null => document.getElementById(HOST_ELEMENT_ID);

/** Every host element on the page, for asserting that re-initialising leaves one. */
export const hostElements = (): HTMLElement[] =>
  Array.from(document.querySelectorAll<HTMLElement>(`#${HOST_ELEMENT_ID}`));

/** The shadow roots attached during this test. */
export const attachedShadowRoots = (): ShadowRoot[] => [...shadowRoots];

/**
 * Testing Library queries bound to the widget's mount point inside the Shadow
 * DOM.
 *
 * The mount point rather than the `ShadowRoot` itself: a `ShadowRoot` is a
 * `DocumentFragment`, and Testing Library's role queries call `.matches()` on
 * the container, which a fragment does not implement. `create-host.ts` appends
 * exactly one element to the root and React renders into it, so its first
 * element child is both a valid container and the whole widget.
 */
export const widget = (): BoundFunctions<typeof queries> => {
  const root = shadowRoots.at(-1);

  if (root === undefined) {
    throw new Error("No shadow root was attached. Did init() run?");
  }

  const mountPoint = root.firstElementChild;

  if (!(mountPoint instanceof HTMLElement)) {
    throw new Error("The shadow root has no element to query.");
  }

  return within(mountPoint);
};

/* -------------------------------------------------------------------------- */
/* Mounting                                                                    */
/* -------------------------------------------------------------------------- */

/** A config with the two required fields filled in, so a test states only what it is about. */
export const aConfig = (overrides: Partial<WidgetConfig> = {}): WidgetConfig => ({
  applicationId: "app_1",
  tokenProvider: async () => TEST_TOKEN,
  ...overrides
});

export const TEST_TOKEN = "customer-issued-jwt";

/**
 * `init()` under `act`.
 *
 * `init` mounts a React root itself, so without this the first render lands
 * outside React's act scope: React warns, and the tree is queried before the
 * effects that finish it have run.
 */
export const initWidget = (config: WidgetConfig = aConfig()): WidgetInstance => {
  let instance: WidgetInstance | undefined;

  act(() => {
    instance = init(config);
  });

  if (instance === undefined) {
    throw new Error("init() did not return an instance.");
  }

  return instance;
};

/**
 * `destroy()` under `act`.
 *
 * Tearing down unmounts a React root, which is a React update like any other;
 * outside `act` React warns and the unmount effects have not necessarily run by
 * the time the assertion after it reads the DOM.
 */
export const destroyWidget = (instance: WidgetInstance): void => {
  act(() => {
    instance.destroy();
  });
};

/**
 * Runs a rejected `init()` under `act`.
 *
 * `init` destroys the previous widget *before* it validates, so a rejected
 * re-initialisation unmounts a React root on its way out — inside the call that
 * throws, which leaves no instance to hand to `destroyWidget`.
 */
export const expectInitToThrow = (config: unknown, message: string | RegExp): void => {
  act(() => {
    expect(() => {
      init(config as WidgetConfig);
    }).toThrow(message);
  });
};

/* -------------------------------------------------------------------------- */
/* Interaction                                                                 */
/* -------------------------------------------------------------------------- */

/**
 * Types into a field inside the widget.
 *
 * **`fireEvent`, not `user-event`, and only for typing.** `user-event` resolves
 * the element its key events go to by reading `document.activeElement` and then
 * descending through `activeElement.shadowRoot` — and the widget's root is
 * attached with `mode: "closed"`, so that property is `null` and the descent
 * stops at the host. From outside, the focused element inside the widget is
 * simply not reachable, which is exactly the isolation `mode: "closed"` is there
 * to provide; every keystroke would be delivered to the host element instead and
 * the field would stay empty.
 *
 * Clicking is unaffected and the suites still use `user-event` for it:
 * `user-event.click` dispatches to the element it is handed rather than to
 * whatever it believes is focused.
 *
 * The cost is that a change event is dispatched in one step rather than as a
 * per-character keyboard sequence. Nothing in the composer depends on that: it
 * is a controlled `<textarea>` whose `onChange` takes `event.target.value`
 * whole, and the one key rule it does have — Enter sends, Shift+Enter does not —
 * is driven explicitly by `pressEnter` below.
 */
export const typeInto = (field: HTMLElement, value: string): void => {
  fireEvent.change(field, { target: { value } });
};

/** Presses Enter in a field, which the composer treats as submit unless Shift is held. */
export const pressEnter = (field: HTMLElement, { shift = false }: { shift?: boolean } = {}): void => {
  fireEvent.keyDown(field, { key: "Enter", shiftKey: shift });
};

/* -------------------------------------------------------------------------- */
/* Network                                                                     */
/* -------------------------------------------------------------------------- */

export interface SendCall {
  pathname: string;
  authorization: string | null;
  /** The correlation id this request sent, which is the only correct fallback when a response echoes a bad one. */
  requestId: string | null;
  body: { message?: string; conversationId?: string };
}

export interface ChatStub {
  readonly fetch: typeof fetch;
  /** Every send that reached the stub, in order. */
  readonly calls: SendCall[];
}

export type SendResponder = (call: SendCall) => Promise<Response> | Response;

/** The success envelope the backend sends for a chat turn. */
export const answers = (message: string, overrides: Partial<SendMessageResult> = {}): Response =>
  new Response(
    JSON.stringify({
      success: true,
      message: "OK",
      data: { conversationId: "conv_1", messageId: "msg_1", message, ...overrides }
    }),
    { status: 200, headers: { "Content-Type": "application/json" } }
  );

/**
 * An error envelope, in the shape the client's `toApiError` parses.
 *
 * `requestId` is optional and unset by default, which is what every suite
 * written before Milestone 57 passes. Given one, it is echoed as the response's
 * `X-Request-Id` — the header a proxy, a WAF or a CDN error page controls, and
 * the value that reaches the widget's "Reference:" line.
 *
 * Note what a `Response` cannot be made to carry: `Headers` rejects a newline, a
 * carriage return and a NUL at construction, so those shapes are unreachable
 * from a test no matter what it asks for. Spaces, tabs, quotes, braces, commas,
 * markup, non-ASCII and unbounded length all pass through.
 */
export const refuses = (status: number, code: string, message: string, requestId?: string): Response =>
  new Response(JSON.stringify({ success: false, message, error: { code } }), {
    status,
    headers: {
      "Content-Type": "application/json",
      ...(requestId === undefined ? {} : { "X-Request-Id": requestId })
    }
  });

/**
 * Stubs `globalThis.fetch` for the one route the widget calls.
 *
 * The transport is stubbed rather than `chatApi`, matching the dashboard suite:
 * `mountWidget` builds the real `@copilot/api-client` from the config, so the
 * client's own header assembly, envelope unwrapping and `toApiError`
 * normalisation all run, and an assertion about a `RATE_LIMITED` message is an
 * assertion about a real `ApiError`.
 *
 * Anything other than the send route rejects by name. The widget is supposed to
 * call exactly one endpoint — session-scoped transcript, no history read — so a
 * second route appearing is a finding, not a missing stub.
 */
export const stubChat = (responder: SendResponder): ChatStub => {
  const calls: SendCall[] = [];

  const impl = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const href = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const url = new URL(href);

    if (!/^\/api\/chat\/applications\/[^/]+\/messages$/.test(url.pathname)) {
      const message = `The widget called ${init?.method ?? "GET"} ${url.pathname}, which is not the send route.`;

      console.error(message);

      throw new Error(message);
    }

    const headers = new Headers(init?.headers);

    const call: SendCall = {
      pathname: url.pathname,
      authorization: headers.get("Authorization"),
      requestId: headers.get("X-Request-Id"),
      body: typeof init?.body === "string" ? JSON.parse(init.body) : {}
    };

    calls.push(call);

    return responder(call);
  };

  const stub: ChatStub = { fetch: impl as typeof fetch, calls };

  vi.stubGlobal("fetch", impl);

  return stub;
};

/**
 * A `fetch` that fails the test if it is ever called.
 *
 * Used by the tests that assert nothing is sent — a `tokenProvider` that throws,
 * a composer that refuses an empty draft.
 */
export const stubNoNetwork = (): void => {
  vi.stubGlobal("fetch", (input: RequestInfo | URL) => {
    const href = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;

    expect.unreachable(`The widget sent a request it should not have sent: ${href}`);
  });
};

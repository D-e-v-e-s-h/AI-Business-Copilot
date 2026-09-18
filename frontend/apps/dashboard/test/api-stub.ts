import type { ApiPagination } from "@copilot/types";

/**
 * The network stub the whole dashboard suite runs against.
 *
 * It replaces `fetch`, not the API client and not the feature hooks. That is
 * deliberate: stubbing `createNotificationsApi` would prove a component calls a
 * function, while stubbing the transport underneath it exercises the real
 * client - its envelope unwrapping, its `expect: "envelope"` mode, its
 * `toApiError` normalisation - so a test that asserts "a 403 renders the access
 * panel" is asserting it about a real `ApiError` built from a real error body,
 * the way the running app builds one.
 *
 * Every response here is a frozen Chapter 9 envelope, because that is what the
 * backend sends.
 */

export interface StubbedCall {
  method: string;
  pathname: string;
  /** Query parameters as sent. An absent filter is absent here too. */
  query: Record<string, string>;
  /** The parsed JSON body, or `undefined` for a bodyless request. */
  body: unknown;
}

export interface StubResponse {
  status: number;
  body: unknown;
  /**
   * Set only by `binary`. When present, `body` is sent through as-is under this
   * content type instead of being JSON-encoded — the one endpoint in the whole
   * API that answers with bytes rather than an envelope.
   */
  contentType?: string;
}

/**
 * A responder may return a promise, which is how a test holds one route in
 * flight while asserting what the page shows in the meantime — the frame where
 * a pager reading `pagination.page` from placeholder data gets it wrong.
 */
export type Responder = StubResponse | ((call: StubbedCall) => StubResponse | Promise<StubResponse>);

/** A success envelope. `extra` carries a sibling field such as `unreadCount`. */
export const ok = <TData>(data: TData, extra: Record<string, unknown> = {}): StubResponse => ({
  status: 200,
  body: { success: true, message: "OK", data, ...extra }
});

/**
 * A paginated envelope. `totalPages` is derived from `total` and `limit` the
 * way the backend derives it, so a test cannot accidentally describe a page
 * count that could not exist.
 */
export const paged = <TItem>(
  items: TItem[],
  pagination: Partial<ApiPagination> = {},
  extra: Record<string, unknown> = {}
): StubResponse => {
  const page = pagination.page ?? 1;
  const limit = pagination.limit ?? 20;
  const total = pagination.total ?? items.length;

  return {
    status: 200,
    body: {
      success: true,
      message: "OK",
      data: items,
      pagination: {
        page,
        limit,
        total,
        totalPages: pagination.totalPages ?? Math.max(Math.ceil(total / limit), 1)
      },
      ...extra
    }
  };
};

/** An error envelope, in the shape `toApiError` parses. */
export const fails = (
  status: number,
  code: string,
  message: string,
  fields?: Record<string, string>
): StubResponse => ({
  status,
  body: {
    success: false,
    message,
    error: { code, ...(fields === undefined ? {} : { fields }) }
  }
});

/** The 403 body the backend actually sends: the bare word, with no detail. */
export const forbidden = (): StubResponse => fails(403, "FORBIDDEN", "Forbidden");

/**
 * The stored PDF, as bytes rather than an envelope.
 *
 * `GET /api/reports/:reportId` is the only route in the API that answers with a
 * body the client reads through `expect: "blob"`. Its *error* responses are
 * ordinary envelopes, so `fails` still covers a failed download.
 */
export const binary = (content: string, contentType = "application/pdf"): StubResponse => ({
  status: 200,
  body: content,
  contentType
});

export interface ApiStub {
  /** Install as `globalThis.fetch`. */
  readonly fetch: typeof fetch;
  /** Every request that reached the stub, in order. */
  readonly calls: StubbedCall[];
  get: (pathname: string, responder: Responder) => ApiStub;
  patch: (pathname: string, responder: Responder) => ApiStub;
  post: (pathname: string, responder: Responder) => ApiStub;
  del: (pathname: string, responder: Responder) => ApiStub;
  /** The calls that hit one route, for asserting what a control actually sent. */
  callsTo: (method: string, pathname: string) => StubbedCall[];
}

const keyOf = (method: string, pathname: string): string => `${method.toUpperCase()} ${pathname}`;

/**
 * Routes are matched on method and exact pathname; the query is handed to the
 * responder rather than matched on, so one handler can answer "the same listing
 * under five different filters" the way the backend does.
 *
 * An unmatched request throws by name. A test that forgets a route should fail
 * saying which one, rather than hanging on a query that never settles.
 */
export const createApiStub = (): ApiStub => {
  const routes = new Map<string, Responder>();
  const calls: StubbedCall[] = [];

  const register =
    (method: string) =>
    (pathname: string, responder: Responder): ApiStub => {
      routes.set(keyOf(method, pathname), responder);

      return stub;
    };

  const fetchImpl = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const href = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const url = new URL(href);
    const method = (init?.method ?? "GET").toUpperCase();

    const call: StubbedCall = {
      method,
      pathname: url.pathname,
      query: Object.fromEntries(url.searchParams.entries()),
      body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined
    };

    calls.push(call);

    const responder = routes.get(keyOf(method, url.pathname));

    if (responder === undefined) {
      const message = `No stub for ${method} ${url.pathname}. Register one with stub.${method.toLowerCase()}("${url.pathname}", ...).`;

      // Reported as well as thrown. The API client catches every rejection from
      // `fetch` and reports it as `CLIENT_NETWORK_ERROR` - "The AI Business
      // Copilot API could not be reached." - so a forgotten route would
      // otherwise surface as a plausible-looking failure state and a test that
      // fails for a reason it does not name.
      console.error(message);

      throw new Error(message);
    }

    const { status, body, contentType } = await (typeof responder === "function" ? responder(call) : responder);

    if (contentType !== undefined) {
      return new Response(body as BodyInit, { status, headers: { "Content-Type": contentType } });
    }

    return new Response(JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json" }
    });
  };

  const stub: ApiStub = {
    fetch: fetchImpl as typeof fetch,
    calls,
    get: register("GET"),
    patch: register("PATCH"),
    post: register("POST"),
    del: register("DELETE"),
    callsTo: (method, pathname) =>
      calls.filter((call) => call.method === method.toUpperCase() && call.pathname === pathname)
  };

  return stub;
};

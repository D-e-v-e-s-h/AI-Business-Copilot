import { describe, expect, it } from "vitest";

import { createApiClient } from "./api-client";
import { ApiError, CLIENT_ERROR_CODES } from "./errors";

type Recorded = { url: string; method: string; headers: Record<string, string>; body: string | null };

const recordingFetch = (
  calls: Recorded[],
  response: () => Response
): typeof fetch =>
  (async (input: RequestInfo | URL, init?: RequestInit) => {
    const headers: Record<string, string> = {};
    new Headers(init?.headers).forEach((value, key) => {
      headers[key] = value;
    });

    calls.push({
      url: String(input),
      method: init?.method ?? "GET",
      headers,
      body: typeof init?.body === "string" ? init.body : null
    });

    return response();
  }) as unknown as typeof fetch;

const jsonResponse = (body: unknown, status = 200, requestId = "server-id"): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "X-Request-Id": requestId }
  });

const clientWith = (calls: Recorded[], response: () => Response) =>
  createApiClient({
    baseUrl: "http://localhost:5000/",
    tokenProvider: async () => "customer-issued-jwt",
    fetchImpl: recordingFetch(calls, response)
  });

describe("request composition", () => {
  it("resolves the base URL, attaches the bearer token and a valid request id", async () => {
    const calls: Recorded[] = [];
    const client = clientWith(calls, () => jsonResponse({ success: true, message: "ok", data: { id: "1" } }));

    await client.request("/api/integrations");

    const [call] = calls;

    expect(call?.url).toBe("http://localhost:5000/api/integrations");
    expect(call?.headers.authorization).toBe("Bearer customer-issued-jwt");
    expect(call?.headers.accept).toBe("application/json");
    // The backend replaces an id outside [A-Za-z0-9_-]{1,128}, which correlates
    // nothing for the caller.
    expect(call?.headers["x-request-id"]).toMatch(/^[A-Za-z0-9_-]{1,128}$/);
  });

  it("omits undefined and null query parameters instead of sending empty ones", async () => {
    const calls: Recorded[] = [];
    const client = clientWith(calls, () => jsonResponse({ success: true, message: "ok", data: [] }));

    await client.request("/api/integrations", {
      query: { page: 1, limit: 20, status: undefined, other: null }
    });

    expect(calls[0]?.url).toBe("http://localhost:5000/api/integrations?page=1&limit=20");
  });

  it("sends no body and no content-type on a GET", async () => {
    const calls: Recorded[] = [];
    const client = clientWith(calls, () => jsonResponse({ success: true, message: "ok", data: {} }));

    await client.request("/api/integrations");

    expect(calls[0]?.body).toBeNull();
    expect(calls[0]?.headers["content-type"]).toBeUndefined();
  });

  it("serialises a body as JSON and sets the content type", async () => {
    const calls: Recorded[] = [];
    const client = clientWith(calls, () => jsonResponse({ success: true, message: "ok", data: {} }));

    await client.request("/api/integrations", { method: "POST", body: { applicationName: "ERP" } });

    expect(calls[0]?.method).toBe("POST");
    expect(calls[0]?.headers["content-type"]).toBe("application/json");
    expect(calls[0]?.body).toBe(JSON.stringify({ applicationName: "ERP" }));
  });
});

describe("response handling", () => {
  it("unwraps the envelope to data by default", async () => {
    const client = clientWith([], () =>
      jsonResponse({ success: true, message: "ok", data: { integrationId: "int-1" } })
    );

    await expect(client.request("/api/integrations/int-1")).resolves.toEqual({ integrationId: "int-1" });
  });

  it('expect: "envelope" preserves the pagination block', async () => {
    // The whole point of the mode: a pager cannot be rendered from the page it
    // is paging.
    const client = clientWith([], () =>
      jsonResponse({
        success: true,
        message: "ok",
        data: [{ integrationId: "int-1" }],
        pagination: { page: 2, limit: 20, total: 41, totalPages: 3 }
      })
    );

    const envelope = await client.request<{
      data: Array<{ integrationId: string }>;
      pagination: { page: number; total: number };
    }>("/api/integrations", { expect: "envelope" });

    expect(envelope.data).toHaveLength(1);
    expect(envelope.pagination).toEqual({ page: 2, limit: 20, total: 41, totalPages: 3 });
  });

  it("rejects a 2xx body that is not the standard success envelope", async () => {
    const client = clientWith([], () => jsonResponse({ integrationId: "int-1" }));

    await expect(client.request("/api/integrations/int-1")).rejects.toMatchObject({
      code: CLIENT_ERROR_CODES.MALFORMED_RESPONSE
    });
  });
});

describe("error normalisation", () => {
  it("turns a validation envelope into an ApiError carrying fields and the request id", async () => {
    const client = clientWith([], () =>
      jsonResponse(
        {
          success: false,
          message: "Validation failed",
          error: { code: "VALIDATION_ERROR", fields: { swaggerUrl: "Required" } }
        },
        400,
        "abc123"
      )
    );

    const error = await client.request("/api/integrations", { method: "POST", body: {} }).catch((caught) => caught);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      code: "VALIDATION_ERROR",
      status: 400,
      fields: { swaggerUrl: "Required" },
      requestId: "abc123"
    });
  });

  it("reports the status when the error body is not an envelope at all", async () => {
    const client = clientWith([], () => new Response("<html>502</html>", { status: 502 }));

    await expect(client.request("/api/integrations")).rejects.toMatchObject({ code: "HTTP_502", status: 502 });
  });

  it("distinguishes a timeout from a cancellation", async () => {
    const hang = ((_url: unknown, init: RequestInit) =>
      new Promise((_resolve, reject) => {
        // An already-aborted signal never fires an "abort" event, so the
        // listener alone would hang forever. Real fetch rejects immediately in
        // that case, and the fake has to behave the same way.
        if (init.signal?.aborted === true) {
          reject(new Error("aborted"));
          return;
        }

        init.signal?.addEventListener("abort", () => {
          reject(new Error("aborted"));
        });
      })) as unknown as typeof fetch;

    const client = createApiClient({
      baseUrl: "http://localhost:5000",
      tokenProvider: async () => "t",
      timeoutMs: 20,
      fetchImpl: hang
    });

    await expect(client.request("/api/chat")).rejects.toMatchObject({ code: CLIENT_ERROR_CODES.TIMEOUT });

    const controller = new AbortController();
    const cancelled = createApiClient({
      baseUrl: "http://localhost:5000",
      tokenProvider: async () => "t",
      timeoutMs: 10_000,
      fetchImpl: hang
    }).request("/api/chat", { signal: controller.signal });

    controller.abort();

    await expect(cancelled).rejects.toMatchObject({ code: CLIENT_ERROR_CODES.ABORTED });
  });
});

/**
 * Milestone 57 — the echoed `X-Request-Id` is a value this client did not
 * produce and does not control.
 *
 * The backend validates the header on the way *in* (`[A-Za-z0-9_-]{1,128}`,
 * `logger.middleware.ts`) precisely because it is caller-controlled. The
 * response is caller-controlled too, from this side: a proxy, a WAF or a CDN
 * error page answers with its own headers, and whatever `ApiError.requestId`
 * ends up holding is rendered to a person — the widget prints it as
 * "Reference:" inside the customer's own page.
 *
 * Every assertion below pins the *fallback identity* rather than merely "not the
 * hostile string": the id that survives has to be **this request's** own id, the
 * one in `X-Request-Id` on the way out, because a fresh UUID would satisfy a
 * weaker assertion while correlating nothing.
 *
 * What these tests cannot reach: a newline, a carriage return or a NUL in the
 * header value. `Headers` rejects all three at construction, so no `Response` can
 * carry them and no client can ever observe them. The backend guards them anyway
 * because it reads from the wire; here the reachable hostile shapes are spaces,
 * tabs, quotes, braces, commas, markup, non-ASCII and unbounded length.
 */
describe("response request id", () => {
  /** The id this request actually sent, which is the only correct fallback. */
  const sentRequestId = (calls: Recorded[]): string | undefined => calls[0]?.headers["x-request-id"];

  const errorEnvelope = (requestId: string, headerName = "X-Request-Id"): Response =>
    new Response(JSON.stringify({ success: false, message: "Nope", error: { code: "CONFLICT" } }), {
      status: 409,
      headers: { "Content-Type": "application/json", [headerName]: requestId }
    });

  const requestIdFrom = async (responseRequestId: string): Promise<{ sent?: string; carried: unknown }> => {
    const calls: Recorded[] = [];
    const client = clientWith(calls, () => errorEnvelope(responseRequestId));

    const error = await client.request("/api/integrations").catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ApiError);

    return { sent: sentRequestId(calls), carried: (error as ApiError).requestId };
  };

  it("preserves a valid echoed id verbatim", async () => {
    const { sent, carried } = await requestIdFrom("Backend_Chosen-Id123");

    expect(carried).toBe("Backend_Chosen-Id123");
    // Not the outbound id: the backend replaced it, and its own is the one in
    // its logs.
    expect(carried).not.toBe(sent);
  });

  it("accepts an id of exactly 128 characters and rejects one of 129", async () => {
    const atLimit = "a".repeat(128);
    const overLimit = "a".repeat(129);

    const accepted = await requestIdFrom(atLimit);
    expect(accepted.carried).toBe(atLimit);

    const rejected = await requestIdFrom(overLimit);
    expect(rejected.carried).toBe(rejected.sent);
    expect(rejected.carried).not.toBe(overLimit);
  });

  it("falls back to this request's own id when the echoed one is unbounded", async () => {
    // A single response header writing an unbounded string into a customer's
    // page is the whole reason this boundary exists.
    const { sent, carried } = await requestIdFrom("X".repeat(4096));

    expect(carried).toBe(sent);
    expect(carried).toMatch(/^[A-Za-z0-9_-]{1,128}$/);
  });

  it.each([
    ["a space", "req 123"],
    ["a tab", "req	123"],
    ["a double quote", 'req"123'],
    ["a JSON fragment", '{"level":"error","msg":"forged"}'],
    ["a comma-joined pair", "first-id,second-id"],
    ["markup", "<script>alert(1)</script>"],
    ["non-ASCII text", "référence"]
  ])("falls back when the echoed id carries %s", async (_label, hostile) => {
    const { sent, carried } = await requestIdFrom(hostile);

    expect(carried).toBe(sent);
    expect(carried).not.toContain(hostile);
  });

  it("falls back when the response carries no id at all", async () => {
    const calls: Recorded[] = [];
    // A proxy's HTML page: no envelope and no correlation header either.
    const client = clientWith(calls, () => new Response("<html>502 Bad Gateway</html>", { status: 502 }));

    const error = await client.request("/api/integrations").catch((caught: unknown) => caught);

    expect(error).toMatchObject({ code: "HTTP_502", status: 502, requestId: sentRequestId(calls) });
  });

  /**
   * The boundary sits above the `expect: "raw"` return, so it covers the success
   * path too — not only the branch that parses an error envelope.
   */
  it("bounds the id on a 2xx that is not the standard success envelope", async () => {
    const calls: Recorded[] = [];
    const client = clientWith(calls, () =>
      new Response(JSON.stringify({ integrationId: "int-1" }), {
        status: 200,
        headers: { "Content-Type": "application/json", "X-Request-Id": "not a valid id" }
      })
    );

    const error = await client.request("/api/integrations/int-1").catch((caught: unknown) => caught);

    // Read after the request, not inside the matcher: `calls` is empty until the
    // stub has actually been called.
    expect(error).toMatchObject({
      code: CLIENT_ERROR_CODES.MALFORMED_RESPONSE,
      requestId: sentRequestId(calls)
    });
  });

  it("bounds the id on a 2xx whose body does not parse as JSON", async () => {
    const calls: Recorded[] = [];
    const client = clientWith(calls, () =>
      new Response("not json at all", {
        status: 200,
        headers: { "Content-Type": "application/json", "X-Request-Id": "{}" }
      })
    );

    const error = await client.request("/api/integrations/int-1").catch((caught: unknown) => caught);

    expect(error).toMatchObject({
      code: CLIENT_ERROR_CODES.MALFORMED_RESPONSE,
      requestId: sentRequestId(calls)
    });
  });

  /** Header names are case-insensitive on the wire; the guard must not depend on casing. */
  it("validates a lowercased echoed header the same way", async () => {
    const calls: Recorded[] = [];
    const client = clientWith(calls, () => errorEnvelope("not a valid id", "x-request-id"));

    const error = await client.request("/api/integrations").catch((caught: unknown) => caught);

    expect(error).toMatchObject({ requestId: sentRequestId(calls) });
  });
});

describe("token provider", () => {
  it("refuses rather than sending anonymous traffic when unconfigured", async () => {
    const client = createApiClient({
      baseUrl: "http://localhost:5000",
      fetchImpl: recordingFetch([], () => jsonResponse({ success: true, message: "ok", data: {} }))
    });

    await expect(client.request("/api/integrations")).rejects.toThrow(/no login of its own/i);
  });

  it("sends no Authorization header when the host reports nobody is signed in", async () => {
    const calls: Recorded[] = [];
    const client = createApiClient({
      baseUrl: "http://localhost:5000",
      tokenProvider: () => null,
      fetchImpl: recordingFetch(calls, () => jsonResponse({ success: true, message: "ok", data: {} }))
    });

    await client.request("/api/integrations");

    expect(calls[0]?.headers.authorization).toBeUndefined();
  });

  it("is called per request, so a rotated token is picked up without rebuilding the client", async () => {
    const calls: Recorded[] = [];
    let token = "first";
    const client = createApiClient({
      baseUrl: "http://localhost:5000",
      tokenProvider: () => token,
      fetchImpl: recordingFetch(calls, () => jsonResponse({ success: true, message: "ok", data: {} }))
    });

    await client.request("/api/integrations");
    token = "second";
    await client.request("/api/integrations");

    expect(calls.map((call) => call.headers.authorization)).toEqual(["Bearer first", "Bearer second"]);
  });
});

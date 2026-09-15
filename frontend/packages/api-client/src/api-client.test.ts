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

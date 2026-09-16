import { describe, expect, it } from "vitest";

import { createApiClient } from "../api-client";
import { ApiError } from "../errors";
import { createReportsApi } from "./reports";

type Recorded = { url: string; method: string; accept: string | null };

const jsonApi = (calls: Recorded[], payload: unknown = { data: [] }, status = 200) => {
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({
      url: String(input),
      method: init?.method ?? "GET",
      accept: new Headers(init?.headers).get("Accept")
    });

    const envelope = status >= 400 ? payload : { success: true, message: "ok", ...(payload as object) };

    return new Response(JSON.stringify(envelope), {
      status,
      headers: { "Content-Type": "application/json", "X-Request-Id": "req-1" }
    });
  }) as unknown as typeof fetch;

  return createReportsApi(
    createApiClient({ baseUrl: "http://localhost:5000", tokenProvider: async () => "jwt", fetchImpl })
  );
};

const pathOf = (call: Recorded | undefined): string =>
  `${call?.method ?? ""} ${(call?.url ?? "").replace("http://localhost:5000", "")}`;

const emptyPage = { data: [], pagination: { page: 1, limit: 20, total: 0, totalPages: 0 } };

describe("route coverage", () => {
  it("maps each method onto a report route the backend already defines", async () => {
    const calls: Recorded[] = [];
    const api = jsonApi(calls, emptyPage);

    await api.list();
    await api.list({ applicationId: "app-1", from: "2026-01-01", to: "2026-01-31", page: 2, limit: 50 });

    expect(calls.map(pathOf)).toEqual([
      "GET /api/reports",
      "GET /api/reports?applicationId=app-1&from=2026-01-01&to=2026-01-31&page=2&limit=50"
    ]);
  });

  it("sends no parameter for an omitted filter rather than an empty one", async () => {
    const calls: Recorded[] = [];
    const api = jsonApi(calls, emptyPage);

    // The backend's list DTO is strict and rejects `from=`; "no filter" has to
    // mean "no key", not "empty value".
    await api.list({ applicationId: "app-1" });

    expect(calls[0]?.url).toBe("http://localhost:5000/api/reports?applicationId=app-1");
  });

  it("encodes a reportId that would otherwise change the path", async () => {
    const calls: Recorded[] = [];
    const api = jsonApi(calls, emptyPage);

    await api.download("rep/1").catch(() => undefined);

    expect(calls[0]?.url).toBe("http://localhost:5000/api/reports/rep%2F1");
  });
});

describe("listing", () => {
  it("keeps the pagination block a pager is rendered from", async () => {
    const api = jsonApi([], {
      data: [{ reportId: "rep-1", fileName: "daily-report.pdf" }],
      pagination: { page: 2, limit: 20, total: 41, totalPages: 3 }
    });

    const result = await api.list({ page: 2 });

    expect(result.pagination).toEqual({ page: 2, limit: 20, total: 41, totalPages: 3 });
    expect(result.data).toHaveLength(1);
  });
});

describe("downloading", () => {
  it("returns the PDF bytes rather than trying to parse an envelope", async () => {
    const fetchImpl = (async () =>
      new Response(new Blob([new Uint8Array([0x25, 0x50, 0x44, 0x46])], { type: "application/pdf" }), {
        status: 200,
        headers: { "Content-Type": "application/pdf" }
      })) as unknown as typeof fetch;

    const api = createReportsApi(
      createApiClient({ baseUrl: "http://localhost:5000", tokenProvider: async () => "jwt", fetchImpl })
    );

    const blob = await api.download("rep-1");

    expect(blob).toBeInstanceOf(Blob);
    expect(blob.type).toBe("application/pdf");
    expect(await blob.text()).toBe("%PDF");
  });

  it("still reports a failure from the error envelope, which stays JSON", async () => {
    const calls: Recorded[] = [];
    const api = jsonApi(
      calls,
      { success: false, message: "Report not found.", error: { code: "NOT_FOUND" } },
      404
    );

    await expect(api.download("rep-1")).rejects.toMatchObject({
      code: "NOT_FOUND",
      status: 404,
      requestId: "req-1"
    });
    await expect(api.download("rep-1")).rejects.toBeInstanceOf(ApiError);
  });
});

import { describe, expect, it } from "vitest";

import { createApiClient } from "../api-client";
import { ApiError } from "../errors";
import { createAnalyticsApi } from "./analytics";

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

  return createAnalyticsApi(
    createApiClient({ baseUrl: "http://localhost:5000", tokenProvider: async () => "jwt", fetchImpl })
  );
};

const pathOf = (call: Recorded | undefined): string =>
  `${call?.method ?? ""} ${(call?.url ?? "").replace("http://localhost:5000", "")}`;

const emptyPage = { data: [], pagination: { page: 1, limit: 20, total: 0, totalPages: 0 } };

const snapshot = {
  analyticsId: "ana-1",
  companyId: "cmp-1",
  applicationId: "app-1",
  date: "2026-08-08",
  metrics: [
    { key: "sales", label: "Total Sales", value: 52000 },
    { key: "orders", label: "Total Orders", value: 210 }
  ],
  aiSummary: "Sales increased by 12% compared to yesterday.",
  status: "COMPLETED",
  createdAt: "2026-08-09T02:00:00.000Z",
  updatedAt: "2026-08-09T02:00:00.000Z"
};

describe("route coverage", () => {
  it("maps each method onto an analytics route the backend already defines", async () => {
    const calls: Recorded[] = [];
    const api = jsonApi(calls, emptyPage);

    await api.list();
    await api.list({ page: 2, limit: 50 });
    await api.listForApplication("app-1");
    await api.listForApplication("app-1", { from: "2026-01-01", to: "2026-01-31", limit: 100 });
    await api.get("ana-1");

    expect(calls.map(pathOf)).toEqual([
      "GET /api/analytics",
      "GET /api/analytics?page=2&limit=50",
      "GET /api/analytics/application/app-1",
      "GET /api/analytics/application/app-1?from=2026-01-01&to=2026-01-31&limit=100",
      "GET /api/analytics/ana-1"
    ]);
  });

  it("issues no write of any kind: the API is read-only", async () => {
    const calls: Recorded[] = [];
    const api = jsonApi(calls, emptyPage);

    await api.list();
    await api.listForApplication("app-1");
    await api.get("ana-1");

    expect(calls.every((call) => call.method === "GET")).toBe(true);
  });

  it("sends no parameter for an omitted filter rather than an empty one", async () => {
    const calls: Recorded[] = [];
    const api = jsonApi(calls, emptyPage);

    // Both DTOs are strict and reject `from=`; "no filter" has to mean "no key",
    // not "empty value".
    await api.listForApplication("app-1", { from: "2026-01-01" });

    expect(calls[0]?.url).toBe("http://localhost:5000/api/analytics/application/app-1?from=2026-01-01");
  });

  it("encodes ids that would otherwise change the path", async () => {
    const calls: Recorded[] = [];
    const api = jsonApi(calls, emptyPage);

    await api.listForApplication("app/1").catch(() => undefined);
    await api.get("ana/1").catch(() => undefined);

    expect(calls.map((call) => call.url)).toEqual([
      "http://localhost:5000/api/analytics/application/app%2F1",
      "http://localhost:5000/api/analytics/ana%2F1"
    ]);
  });
});

describe("company-wide listing", () => {
  it("keeps the pagination block a pager is rendered from", async () => {
    const api = jsonApi([], {
      data: [snapshot],
      pagination: { page: 2, limit: 20, total: 41, totalPages: 3 }
    });

    const result = await api.list({ page: 2 });

    expect(result.pagination).toEqual({ page: 2, limit: 20, total: 41, totalPages: 3 });
    expect(result.data).toHaveLength(1);
  });
});

describe("per-application listing", () => {
  it("returns the array itself, since this route sends no pagination block", async () => {
    const api = jsonApi([], { data: [snapshot] });

    const result = await api.listForApplication("app-1");

    expect(Array.isArray(result)).toBe(true);
    expect(result[0]?.analyticsId).toBe("ana-1");
  });

  it("surfaces the backend's own 400 when from is after to rather than pre-checking it", async () => {
    const calls: Recorded[] = [];
    const api = jsonApi(
      calls,
      {
        success: false,
        message: "'from' date must not be after 'to' date.",
        error: { code: "VALIDATION_ERROR", fields: { from: "'from' must not be after 'to'" } }
      },
      400
    );

    await expect(api.listForApplication("app-1", { from: "2026-02-01", to: "2026-01-01" })).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
      status: 400,
      fields: { from: "'from' must not be after 'to'" }
    });
    // The request is still sent: the validation rule is the backend's, and a
    // second copy of it here could disagree with it.
    expect(calls).toHaveLength(1);
  });
});

describe("single snapshot", () => {
  it("unwraps the envelope to the record", async () => {
    const api = jsonApi([], { data: snapshot });

    const result = await api.get("ana-1");

    expect(result.metrics).toHaveLength(2);
    expect(result.aiSummary).toBe("Sales increased by 12% compared to yesterday.");
  });

  it("reports a 404 as an ApiError carrying the correlation id", async () => {
    const api = jsonApi([], { success: false, message: "Analytics record not found.", error: { code: "NOT_FOUND" } }, 404);

    await expect(api.get("ana-1")).rejects.toBeInstanceOf(ApiError);
    await expect(api.get("ana-1")).rejects.toMatchObject({ code: "NOT_FOUND", status: 404, requestId: "req-1" });
  });

  it("reports the 403 a role without analytics:view receives", async () => {
    const api = jsonApi(
      [],
      { success: false, message: "You do not have permission to perform this action.", error: { code: "FORBIDDEN" } },
      403
    );

    await expect(api.list()).rejects.toMatchObject({ code: "FORBIDDEN", status: 403 });
  });
});

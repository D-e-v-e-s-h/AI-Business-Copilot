import { describe, expect, it } from "vitest";

import { createApiClient } from "../api-client";
import { ApiError } from "../errors";
import { createActivityLogsApi } from "./activity-logs";

type Recorded = { url: string; method: string };

const activityLog = {
  activityLogId: "act-1",
  companyId: "cmp-1",
  userId: "usr_001",
  action: "UPDATE",
  resource: "INTEGRATION",
  resourceId: "int-1",
  status: "SUCCESS",
  metadata: { fields: ["applicationName"], count: 1, wasActive: true, previousName: null },
  createdAt: "2026-09-01T08:00:00.000Z"
};

const emptyPage = { data: [], pagination: { page: 1, limit: 20, total: 0, totalPages: 0 } };

const jsonApi = (calls: Recorded[], payload: unknown = emptyPage, status = 200) => {
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), method: init?.method ?? "GET" });

    const envelope = status >= 400 ? payload : { success: true, message: "ok", ...(payload as object) };

    return new Response(JSON.stringify(envelope), {
      status,
      headers: { "Content-Type": "application/json", "X-Request-Id": "req-1" }
    });
  }) as unknown as typeof fetch;

  return createActivityLogsApi(
    createApiClient({ baseUrl: "http://localhost:5000", tokenProvider: async () => "jwt", fetchImpl })
  );
};

const pathOf = (call: Recorded | undefined): string =>
  `${call?.method ?? ""} ${(call?.url ?? "").replace("http://localhost:5000", "")}`;

describe("route coverage", () => {
  it("maps each method onto an activity-log route the backend already defines", async () => {
    const calls: Recorded[] = [];
    const api = jsonApi(calls, { data: [activityLog], pagination: emptyPage.pagination });

    await api.list();
    await api.get("act-1");

    // Two routes, both reads. There is no third: logs are written by business
    // operations through the internal ActivityLogger port, never by a client.
    expect(calls.map(pathOf)).toEqual(["GET /api/activity-logs", "GET /api/activity-logs/act-1"]);
  });

  it("issues only GET requests", async () => {
    const calls: Recorded[] = [];
    const api = jsonApi(calls, { data: activityLog });

    await api.list({ page: 2 });
    await api.get("act-1");

    expect(calls.every((call) => call.method === "GET")).toBe(true);
  });

  it("sends no companyId on either route", async () => {
    const calls: Recorded[] = [];
    const api = jsonApi(calls, { data: activityLog });

    await api.list({ userId: "usr_001", action: "UPDATE", resource: "INTEGRATION", page: 2, limit: 50 });
    await api.get("act-1");

    // The backend applies the company from the verified token, and its DTO is
    // strict - a companyId would be a 400, not a wider scope. `userId` is a
    // filter *within* that company and is expected on the listing.
    for (const call of calls) {
      expect(call.url).not.toContain("companyId");
    }
  });

  it("encodes an activityLogId that would otherwise change the path", async () => {
    const calls: Recorded[] = [];
    const api = jsonApi(calls, { data: activityLog });

    await api.get("act/1");
    await api.get("../../integrations");
    await api.get("act 1");

    expect(calls.map((call) => call.url)).toEqual([
      "http://localhost:5000/api/activity-logs/act%2F1",
      "http://localhost:5000/api/activity-logs/..%2F..%2Fintegrations",
      "http://localhost:5000/api/activity-logs/act%201"
    ]);
  });
});

describe("listing", () => {
  it("omits an unspecified filter rather than sending an empty one", async () => {
    const calls: Recorded[] = [];
    const api = jsonApi(calls);

    await api.list();
    await api.list({ page: 3 });

    // The strict DTO rejects `userId=` (non-empty after trimming) and `from=`
    // (a real YYYY-MM-DD date), so "no filter" has to mean "no parameter".
    expect(calls[0]?.url).toBe("http://localhost:5000/api/activity-logs");
    expect(calls[1]?.url).toBe("http://localhost:5000/api/activity-logs?page=3");
  });

  it("combines every filter the frozen contract defines", async () => {
    const calls: Recorded[] = [];
    const api = jsonApi(calls);

    // "These can also be combined" - Architecture_Design.excalidraw.
    await api.list({
      userId: "usr_001",
      action: "UPDATE",
      resource: "REPORT_SETTINGS",
      from: "2026-08-01",
      to: "2026-08-10",
      page: 1,
      limit: 20
    });

    expect(calls[0]?.url).toBe(
      "http://localhost:5000/api/activity-logs?userId=usr_001&action=UPDATE&resource=REPORT_SETTINGS&from=2026-08-01&to=2026-08-10&page=1&limit=20"
    );
  });

  it("sends each filter on its own, since they are independent", async () => {
    const calls: Recorded[] = [];
    const api = jsonApi(calls);

    await api.list({ userId: "usr_001" });
    await api.list({ action: "GENERATE" });
    await api.list({ resource: "REPORT" });
    await api.list({ from: "2026-08-01" });
    await api.list({ to: "2026-08-10" });

    expect(calls.map((call) => call.url.replace("http://localhost:5000/api/activity-logs", ""))).toEqual([
      "?userId=usr_001",
      "?action=GENERATE",
      "?resource=REPORT",
      "?from=2026-08-01",
      "?to=2026-08-10"
    ]);
  });

  it("escapes a userId rather than letting it add a parameter", async () => {
    const calls: Recorded[] = [];
    const api = jsonApi(calls);

    // The field is free text - there is no users endpoint to pick from - so a
    // value carrying a separator must not become a second filter.
    await api.list({ userId: "usr&limit=100" });

    expect(calls[0]?.url).toBe("http://localhost:5000/api/activity-logs?userId=usr%26limit%3D100");
  });

  it("keeps the pagination block, which unwrapping to data would discard", async () => {
    const api = jsonApi([], {
      data: [activityLog],
      pagination: { page: 2, limit: 20, total: 41, totalPages: 3 }
    });

    const result = await api.list({ page: 2 });

    expect(result.data).toHaveLength(1);
    expect(result.pagination).toEqual({ page: 2, limit: 20, total: 41, totalPages: 3 });
  });

  it("returns rows carrying every field the response defines", async () => {
    const api = jsonApi([], { data: [activityLog], pagination: emptyPage.pagination });

    const result = await api.list();

    expect(result.data[0]).toEqual(activityLog);
  });

  it("preserves a SYSTEM actor rather than treating it as a missing user", async () => {
    // Scheduler-initiated activity - report generation - is attributed to the
    // reserved SYSTEM actor, which is a real value and not an absent one.
    const api = jsonApi([], {
      data: [{ ...activityLog, userId: "SYSTEM", action: "GENERATE", resource: "REPORT" }],
      pagination: emptyPage.pagination
    });

    const result = await api.list();

    expect(result.data[0]?.userId).toBe("SYSTEM");
  });

  it("preserves an empty metadata object rather than dropping the field", async () => {
    const api = jsonApi([], { data: [{ ...activityLog, metadata: {} }], pagination: emptyPage.pagination });

    const result = await api.list();

    expect(result.data[0]?.metadata).toEqual({});
  });
});

describe("single activity log", () => {
  it("unwraps the envelope to the log itself", async () => {
    const api = jsonApi([], { data: activityLog });

    await expect(api.get("act-1")).resolves.toEqual(activityLog);
  });
});

describe("errors", () => {
  it("surfaces a 403 from a role without activity-log:view", async () => {
    const api = jsonApi([], { success: false, message: "Forbidden", error: { code: "FORBIDDEN" } }, 403);

    await expect(api.list()).rejects.toMatchObject({ status: 403, code: "FORBIDDEN", requestId: "req-1" });
    await expect(api.get("act-1")).rejects.toBeInstanceOf(ApiError);
  });

  it("surfaces a 404 for an unknown id and for another company alike", async () => {
    const api = jsonApi([], { success: false, message: "Activity log not found.", error: { code: "NOT_FOUND" } }, 404);

    await expect(api.get("act-1")).rejects.toMatchObject({ status: 404, code: "NOT_FOUND" });
  });

  it("surfaces the 400 the use case raises for an inverted date range", async () => {
    const api = jsonApi(
      [],
      {
        success: false,
        message: "Validation failed",
        error: { code: "VALIDATION_ERROR", fields: { "query.from": "from must be earlier than or equal to to" } }
      },
      400
    );

    // The backend refuses the range rather than answering with an empty page.
    // The dashboard checks the same rule before sending, but the backend's
    // answer is the one that decides, and it survives the client intact.
    await expect(api.list({ from: "2026-08-10", to: "2026-08-01" })).rejects.toMatchObject({
      status: 400,
      code: "VALIDATION_ERROR",
      fields: { "query.from": "from must be earlier than or equal to to" }
    });
  });

  it("surfaces a 400 from the strict DTO for an unknown action", async () => {
    const api = jsonApi(
      [],
      {
        success: false,
        message: "Validation failed",
        error: { code: "VALIDATION_ERROR", fields: { "query.action": "Invalid enum value" } }
      },
      400
    );

    await expect(api.list()).rejects.toMatchObject({ status: 400, code: "VALIDATION_ERROR" });
  });

  it("surfaces a 429 from the post-auth rate limit on this router", async () => {
    const api = jsonApi([], { success: false, message: "Too many requests", error: { code: "RATE_LIMITED" } }, 429);

    await expect(api.list()).rejects.toMatchObject({ status: 429, code: "RATE_LIMITED" });
  });
});

import { describe, expect, it } from "vitest";

import { createApiClient } from "../api-client";
import { createIntegrationsApi } from "./integrations";

type Recorded = { url: string; method: string; body: string | null };

const apiWith = (calls: Recorded[], payload: unknown = { integrationId: "int-1" }) => {
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({
      url: String(input),
      method: init?.method ?? "GET",
      body: typeof init?.body === "string" ? init.body : null
    });

    return new Response(JSON.stringify({ success: true, message: "ok", ...(payload as object) }), {
      status: 200,
      headers: { "Content-Type": "application/json" }
    });
  }) as unknown as typeof fetch;

  return createIntegrationsApi(
    createApiClient({ baseUrl: "http://localhost:5000", tokenProvider: async () => "jwt", fetchImpl })
  );
};

describe("route coverage", () => {
  it("maps each method onto the backend route the architecture already defines", async () => {
    const calls: Recorded[] = [];
    const api = apiWith(calls, { data: { integrationId: "int-1" } });

    await api.get("int-1");
    await api.create({
      applicationName: "ERP",
      applicationType: "INVENTORY",
      baseApiUrl: "https://erp.customer.com/api",
      swaggerUrl: "https://erp.customer.com/swagger.json",
      authenticationType: "NONE",
      injectSettings: false
    });
    await api.update("int-1", { applicationName: "Renamed" });
    await api.activate("int-1");
    await api.deactivate("int-1");
    await api.getStatus("int-1");
    await api.testConnection("int-1");
    await api.generateTools("int-1");

    expect(calls.map((call) => `${call.method} ${call.url.replace("http://localhost:5000", "")}`)).toEqual([
      "GET /api/integrations/int-1",
      "POST /api/integrations",
      "PATCH /api/integrations/int-1",
      "PATCH /api/integrations/int-1/activate",
      "PATCH /api/integrations/int-1/deactivate",
      "GET /api/integrations/int-1/status",
      "POST /api/integrations/int-1/test-connection",
      "POST /api/integrations/int-1/generate-tools"
    ]);
  });

  it("sends no body on the action routes, which take none", async () => {
    const calls: Recorded[] = [];
    const api = apiWith(calls, { data: {} });

    await api.activate("int-1");
    await api.deactivate("int-1");
    await api.testConnection("int-1");

    expect(calls.every((call) => call.body === null)).toBe(true);
  });

  it("encodes an id that would otherwise change the path", async () => {
    const calls: Recorded[] = [];
    const api = apiWith(calls, { data: {} });

    await api.get("int/1");

    expect(calls[0]?.url).toBe("http://localhost:5000/api/integrations/int%2F1");
  });
});

describe("list", () => {
  it("returns the whole envelope, so pagination survives", async () => {
    const calls: Recorded[] = [];
    const api = apiWith(calls, {
      data: [{ integrationId: "int-1" }],
      pagination: { page: 2, limit: 20, total: 41, totalPages: 3 }
    });

    const result = await api.list({ page: 2, limit: 20, status: "ACTIVE" });

    expect(result.pagination).toEqual({ page: 2, limit: 20, total: 41, totalPages: 3 });
    expect(result.data).toHaveLength(1);
    expect(calls[0]?.url).toBe("http://localhost:5000/api/integrations?page=2&limit=20&status=ACTIVE");
  });

  it("sends no status parameter when no filter is applied", async () => {
    // The backend's query schema is strict and rejects an empty status, so
    // "no filter" has to mean "no parameter".
    const calls: Recorded[] = [];
    const api = apiWith(calls, { data: [], pagination: { page: 1, limit: 20, total: 0, totalPages: 0 } });

    await api.list({ page: 1 });

    expect(calls[0]?.url).toBe("http://localhost:5000/api/integrations?page=1");
  });

  it("defaults to no query at all when called with nothing", async () => {
    const calls: Recorded[] = [];
    const api = apiWith(calls, { data: [], pagination: { page: 1, limit: 20, total: 0, totalPages: 0 } });

    await api.list();

    expect(calls[0]?.url).toBe("http://localhost:5000/api/integrations");
  });
});

describe("create and update bodies", () => {
  it("passes the body through unchanged, including allowedOrigins", async () => {
    const calls: Recorded[] = [];
    const api = apiWith(calls, { data: {} });

    await api.create({
      applicationName: "ERP",
      applicationType: "INVENTORY",
      baseApiUrl: "https://erp.customer.com/api",
      swaggerUrl: "https://erp.customer.com/swagger.json",
      allowedOrigins: ["https://shop.customer.com"],
      authenticationType: "BEARER",
      credentials: { bearerToken: "secret" },
      injectSettings: false
    });

    const body = JSON.parse(calls[0]?.body ?? "{}") as Record<string, unknown>;

    expect(body.allowedOrigins).toEqual(["https://shop.customer.com"]);
    expect(body.credentials).toEqual({ bearerToken: "secret" });
    // The backend validates .strict(), so nothing may be added on the way out.
    expect(Object.keys(body).sort()).toEqual(
      [
        "allowedOrigins",
        "applicationName",
        "applicationType",
        "authenticationType",
        "baseApiUrl",
        "credentials",
        "injectSettings",
        "swaggerUrl"
      ].sort()
    );
  });

  it("sends an empty allowedOrigins array when one is given, rather than dropping it", async () => {
    // [] is how an owner revokes browser access; dropping it would silently
    // leave the previous origins in place.
    const calls: Recorded[] = [];
    const api = apiWith(calls, { data: {} });

    await api.update("int-1", { allowedOrigins: [] });

    expect(JSON.parse(calls[0]?.body ?? "{}")).toEqual({ allowedOrigins: [] });
  });
});

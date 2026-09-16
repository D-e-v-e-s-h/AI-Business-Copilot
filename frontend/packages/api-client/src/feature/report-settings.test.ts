import type { CreateReportSettingsRequest } from "@copilot/types";
import { describe, expect, it } from "vitest";

import { createApiClient } from "../api-client";
import { createReportSettingsApi } from "./report-settings";

type Recorded = { url: string; method: string; body: string | null };

const apiWith = (calls: Recorded[], payload: unknown = { data: {} }, status = 200) => {
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({
      url: String(input),
      method: init?.method ?? "GET",
      body: typeof init?.body === "string" ? init.body : null
    });

    const envelope = status >= 400 ? payload : { success: true, message: "ok", ...(payload as object) };

    return new Response(JSON.stringify(envelope), {
      status,
      headers: { "Content-Type": "application/json", "X-Request-Id": "req-1" }
    });
  }) as unknown as typeof fetch;

  return createReportSettingsApi(
    createApiClient({ baseUrl: "http://localhost:5000", tokenProvider: async () => "jwt", fetchImpl })
  );
};

const pathOf = (call: Recorded | undefined): string =>
  `${call?.method ?? ""} ${(call?.url ?? "").replace("http://localhost:5000", "")}`;

const createBody: CreateReportSettingsRequest = {
  applicationId: "app-1",
  isEnabled: true,
  reportTime: "08:00",
  timezone: "Asia/Kolkata",
  reportFrequency: "DAILY",
  deliveryChannel: "WHATSAPP",
  deliveryDestination: "+919876543210",
  selectedSections: ["salesTrend"],
  sectionToolMapping: { salesTrend: "tool-1" },
  sectionFieldMapping: { salesTrend: { labelField: "data.month", valueField: "data.total" } }
};

describe("route coverage", () => {
  it("maps each method onto the report-settings route the backend already defines", async () => {
    const calls: Recorded[] = [];
    const api = apiWith(calls);

    await api.get("app-1");
    await api.create({ ...createBody });
    await api.update("setting-1", { isEnabled: false });

    expect(calls.map(pathOf)).toEqual([
      // Read by application - there is one settings document per application.
      "GET /api/report-settings/app-1",
      "POST /api/report-settings",
      // Written by its own id, which is the backend's asymmetry, not ours.
      "PATCH /api/report-settings/setting-1"
    ]);
  });

  it("encodes ids that would otherwise change the path", async () => {
    const calls: Recorded[] = [];
    const api = apiWith(calls);

    await api.get("app/1");
    await api.update("setting/1", { isEnabled: true });

    expect(calls[0]?.url).toBe("http://localhost:5000/api/report-settings/app%2F1");
    expect(calls[1]?.url).toBe("http://localhost:5000/api/report-settings/setting%2F1");
  });
});

describe("bodies", () => {
  it("sends the create body through unchanged, adding and dropping nothing", async () => {
    const calls: Recorded[] = [];
    const api = apiWith(calls);

    await api.create({ ...createBody });

    // The backend DTO is strict: an invented field would be a 400, and a
    // dropped one would be a silently incomplete document.
    expect(JSON.parse(calls[0]?.body ?? "{}")).toEqual(createBody);
  });

  it("sends only the fields a patch carries", async () => {
    const calls: Recorded[] = [];
    const api = apiWith(calls);

    await api.update("setting-1", { reportTime: "09:30", timezone: "Europe/London" });

    expect(JSON.parse(calls[0]?.body ?? "{}")).toEqual({ reportTime: "09:30", timezone: "Europe/London" });
  });
});

describe("failures", () => {
  it("surfaces the 404 that means 'not configured yet' as an ordinary ApiError", async () => {
    const api = apiWith(
      [],
      { success: false, message: "Report settings not found for this application.", error: { code: "NOT_FOUND" } },
      404
    );

    await expect(api.get("app-1")).rejects.toMatchObject({ code: "NOT_FOUND", status: 404 });
  });

  it("carries field-level validation messages back for the form to render", async () => {
    const api = apiWith(
      [],
      {
        success: false,
        message: "Validation failed",
        error: {
          code: "VALIDATION_ERROR",
          fields: { "sectionToolMapping.salesTrend": 'sectionToolMapping.salesTrend is required when "salesTrend" is selected' }
        }
      },
      400
    );

    await expect(api.create({ ...createBody })).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
      fields: {
        "sectionToolMapping.salesTrend": 'sectionToolMapping.salesTrend is required when "salesTrend" is selected'
      }
    });
  });

  it("reports the 409 raised when settings already exist for the application", async () => {
    const api = apiWith(
      [],
      { success: false, message: "Report settings already exist for this application.", error: { code: "CONFLICT" } },
      409
    );

    await expect(api.create({ ...createBody })).rejects.toMatchObject({ code: "CONFLICT", status: 409 });
  });
});

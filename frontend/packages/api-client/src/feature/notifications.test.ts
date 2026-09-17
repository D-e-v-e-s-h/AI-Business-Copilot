import { describe, expect, it } from "vitest";

import { createApiClient } from "../api-client";
import { ApiError } from "../errors";
import { createNotificationsApi } from "./notifications";

type Recorded = { url: string; method: string };

const notification = {
  notificationId: "ntf-1",
  type: "SUCCESS",
  message: "Your report is ready.",
  isRead: false,
  redirectPath: "/reports",
  createdAt: "2026-09-01T08:00:00.000Z",
  updatedAt: "2026-09-01T08:00:00.000Z"
};

const emptyPage = { data: [], pagination: { page: 1, limit: 20, total: 0, totalPages: 0 }, unreadCount: 0 };

const jsonApi = (calls: Recorded[], payload: unknown = emptyPage, status = 200) => {
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), method: init?.method ?? "GET" });

    const envelope = status >= 400 ? payload : { success: true, message: "ok", ...(payload as object) };

    return new Response(JSON.stringify(envelope), {
      status,
      headers: { "Content-Type": "application/json", "X-Request-Id": "req-1" }
    });
  }) as unknown as typeof fetch;

  return createNotificationsApi(
    createApiClient({ baseUrl: "http://localhost:5000", tokenProvider: async () => "jwt", fetchImpl })
  );
};

const pathOf = (call: Recorded | undefined): string =>
  `${call?.method ?? ""} ${(call?.url ?? "").replace("http://localhost:5000", "")}`;

describe("route coverage", () => {
  it("maps each method onto a notification route the backend already defines", async () => {
    const calls: Recorded[] = [];
    const api = jsonApi(calls, emptyPage);

    await api.list();
    await api.get("ntf-1");
    await api.markRead("ntf-1");
    await api.markAllRead();
    await api.remove("ntf-1");
    await api.removeAll();

    expect(calls.map(pathOf)).toEqual([
      "GET /api/notifications",
      "GET /api/notifications/ntf-1",
      "PATCH /api/notifications/ntf-1/read",
      "PATCH /api/notifications/read-all",
      "DELETE /api/notifications/ntf-1",
      "DELETE /api/notifications"
    ]);
  });

  it("sends no ownership parameter on any route", async () => {
    const calls: Recorded[] = [];
    const api = jsonApi(calls, emptyPage);

    await api.list({ isRead: false, page: 2, limit: 50 });
    await api.markAllRead();
    await api.removeAll();

    // Every route is scoped to the caller by the backend from the verified
    // token, and the two bulk DTOs are z.object({}).strict() - a stray userId
    // would be a 400, not a wider scope.
    for (const call of calls) {
      expect(call.url).not.toContain("userId");
      expect(call.url).not.toContain("companyId");
    }
  });

  it("encodes a notificationId that would otherwise change the path", async () => {
    const calls: Recorded[] = [];
    const api = jsonApi(calls, { data: notification });

    await api.get("ntf/1");
    await api.markRead("../read-all");
    await api.remove("ntf 1");

    expect(calls.map((call) => call.url)).toEqual([
      "http://localhost:5000/api/notifications/ntf%2F1",
      "http://localhost:5000/api/notifications/..%2Fread-all/read",
      "http://localhost:5000/api/notifications/ntf%201"
    ]);
  });

  it("cannot route an id onto the collection-wide bulk operations", async () => {
    const calls: Recorded[] = [];
    const api = jsonApi(calls, { data: notification });

    // "read-all" as an id must reach the single-notification route, not the
    // bulk one the backend registers ahead of it.
    await api.markRead("read-all");

    expect(pathOf(calls[0])).toBe("PATCH /api/notifications/read-all/read");
  });
});

describe("listing", () => {
  it("omits an unspecified filter rather than sending an empty one", async () => {
    const calls: Recorded[] = [];
    const api = jsonApi(calls);

    await api.list();
    await api.list({ page: 3 });

    expect(calls[0]?.url).toBe("http://localhost:5000/api/notifications");
    expect(calls[1]?.url).toBe("http://localhost:5000/api/notifications?page=3");
  });

  it("sends isRead=false rather than dropping it", async () => {
    const calls: Recorded[] = [];
    const api = jsonApi(calls);

    // The read-only filter. A client that treated `false` as "no filter" would
    // silently show unread notifications too - the exact bug the backend's
    // explicit "true"/"false" enum exists to prevent on its own side.
    await api.list({ isRead: false });
    await api.list({ isRead: true });

    expect(calls[0]?.url).toBe("http://localhost:5000/api/notifications?isRead=false");
    expect(calls[1]?.url).toBe("http://localhost:5000/api/notifications?isRead=true");
  });

  it("keeps pagination and unreadCount, which unwrapping to data would discard", async () => {
    const api = jsonApi([], {
      data: [notification],
      pagination: { page: 2, limit: 20, total: 41, totalPages: 3 },
      unreadCount: 7
    });

    const result = await api.list({ page: 2 });

    expect(result.data).toHaveLength(1);
    expect(result.pagination).toEqual({ page: 2, limit: 20, total: 41, totalPages: 3 });
    expect(result.unreadCount).toBe(7);
  });

  it("reports an unreadCount that does not track the filtered page", async () => {
    // The backend counts the owner's whole collection, so a page of one read
    // notification can legitimately carry a non-zero unread count.
    const api = jsonApi([], {
      data: [{ ...notification, isRead: true }],
      pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
      unreadCount: 12
    });

    const result = await api.list({ isRead: true });

    expect(result.unreadCount).toBe(12);
  });
});

describe("single notification", () => {
  it("unwraps the envelope for get, markRead and remove", async () => {
    const api = jsonApi([], { data: { ...notification, isRead: true } });

    await expect(api.get("ntf-1")).resolves.toMatchObject({ notificationId: "ntf-1" });
    await expect(api.markRead("ntf-1")).resolves.toMatchObject({ isRead: true });
    await expect(api.remove("ntf-1")).resolves.toMatchObject({ notificationId: "ntf-1" });
  });

  it("preserves a null redirectPath rather than defaulting it", async () => {
    const api = jsonApi([], { data: { ...notification, redirectPath: null } });

    // null means "not linkable" and is the value for every trigger except
    // Report Generated. A default here would invent a destination.
    await expect(api.get("ntf-1")).resolves.toMatchObject({ redirectPath: null });
  });
});

describe("bulk operations", () => {
  it("returns the counts the backend actually touched", async () => {
    await expect(jsonApi([], { data: { updatedCount: 5 } }).markAllRead()).resolves.toEqual({ updatedCount: 5 });
    await expect(jsonApi([], { data: { deletedCount: 9 } }).removeAll()).resolves.toEqual({ deletedCount: 9 });
  });

  it("treats nothing-to-do as a successful zero", async () => {
    await expect(jsonApi([], { data: { updatedCount: 0 } }).markAllRead()).resolves.toEqual({ updatedCount: 0 });
    await expect(jsonApi([], { data: { deletedCount: 0 } }).removeAll()).resolves.toEqual({ deletedCount: 0 });
  });

  it("sends no query string, which the strict empty DTO would reject", async () => {
    const calls: Recorded[] = [];
    const api = jsonApi(calls, { data: { updatedCount: 0 } });

    await api.markAllRead();
    await api.removeAll();

    expect(calls.every((call) => !call.url.includes("?"))).toBe(true);
  });
});

describe("errors", () => {
  it("surfaces a 403 from a role without the notification permission", async () => {
    const api = jsonApi([], { success: false, message: "Forbidden", error: { code: "FORBIDDEN" } }, 403);

    await expect(api.removeAll()).rejects.toMatchObject({ status: 403, code: "FORBIDDEN", requestId: "req-1" });
  });

  it("surfaces a 404 for a notification that is already gone", async () => {
    const api = jsonApi([], { success: false, message: "Notification not found", error: { code: "NOT_FOUND" } }, 404);

    await expect(api.markRead("ntf-1")).rejects.toBeInstanceOf(ApiError);
    await expect(api.remove("ntf-1")).rejects.toMatchObject({ status: 404, code: "NOT_FOUND" });
  });

  it("surfaces a 429 from the post-auth rate limit on this router", async () => {
    const api = jsonApi([], { success: false, message: "Too many requests", error: { code: "RATE_LIMITED" } }, 429);

    await expect(api.list()).rejects.toMatchObject({ status: 429, code: "RATE_LIMITED" });
  });

  it("surfaces a 400 from the strict list DTO with its field errors", async () => {
    const api = jsonApi(
      [],
      {
        success: false,
        message: "Validation failed",
        error: { code: "VALIDATION_ERROR", fields: { "query.isRead": "isRead must be true or false" } }
      },
      400
    );

    await expect(api.list()).rejects.toMatchObject({
      status: 400,
      code: "VALIDATION_ERROR",
      fields: { "query.isRead": "isRead must be true or false" }
    });
  });
});

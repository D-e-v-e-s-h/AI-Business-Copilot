import { describe, expect, it } from "vitest";

import { createApiClient } from "../api-client";
import { ApiError } from "../errors";
import { createAccessControlApi } from "./access-control";

type Recorded = { url: string; method: string; body: string | null };

const jsonApi = (calls: Recorded[], payload: unknown = { data: [] }, status = 200) => {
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

  return createAccessControlApi(
    createApiClient({ baseUrl: "http://localhost:5000", tokenProvider: async () => "jwt", fetchImpl })
  );
};

const pathOf = (call: Recorded | undefined): string =>
  `${call?.method ?? ""} ${(call?.url ?? "").replace("http://localhost:5000", "")}`;

const emptyPage = { data: [], pagination: { page: 1, limit: 20, total: 0, totalPages: 0 } };

const role = {
  aiRoleId: "role-1",
  roleName: "Support Lead",
  mappedMainRole: "SupportLead",
  isActive: true,
  createdAt: "2026-09-01T10:00:00.000Z",
  updatedAt: "2026-09-01T10:00:00.000Z"
};

describe("route coverage", () => {
  it("maps each method onto an access-control route the backend already defines", async () => {
    const calls: Recorded[] = [];
    const api = jsonApi(calls, emptyPage);

    await api.listRoles();
    await api.listRoles({ isActive: true, page: 2, limit: 50 });
    await api.getRole("role-1");
    await api.createRole({ roleName: "Support Lead", mappedMainRole: "SupportLead" });
    await api.updateRole("role-1", { roleName: "Support" });
    await api.activateRole("role-1");
    await api.deactivateRole("role-1");
    await api.listAvailablePermissions();
    await api.getRolePermissions("role-1");
    await api.updateRolePermissions("role-1", { permissions: ["analytics:view"] });

    expect(calls.map(pathOf)).toEqual([
      "GET /api/access-control/roles",
      "GET /api/access-control/roles?isActive=true&page=2&limit=50",
      "GET /api/access-control/roles/role-1",
      "POST /api/access-control/roles",
      "PATCH /api/access-control/roles/role-1",
      "PATCH /api/access-control/roles/role-1/activate",
      "PATCH /api/access-control/roles/role-1/deactivate",
      "GET /api/access-control/permissions",
      "GET /api/access-control/roles/role-1/permissions",
      "PATCH /api/access-control/roles/role-1/permissions"
    ]);
  });

  it("exposes no delete method, because the backend defines no delete route", () => {
    const api = jsonApi([], emptyPage);

    expect((api as unknown as Record<string, unknown>).deleteRole).toBeUndefined();
  });

  it("sends isActive=false rather than omitting it", async () => {
    const calls: Recorded[] = [];
    const api = jsonApi(calls, emptyPage);

    // The backend takes the literal strings "true"/"false" precisely so that a
    // false filter cannot be read as true; dropping it would list both.
    await api.listRoles({ isActive: false });

    expect(calls[0]?.url).toBe("http://localhost:5000/api/access-control/roles?isActive=false");
  });

  it("sends no parameter for an omitted filter rather than an empty one", async () => {
    const calls: Recorded[] = [];
    const api = jsonApi(calls, emptyPage);

    await api.listRoles({ page: 3 });

    expect(calls[0]?.url).toBe("http://localhost:5000/api/access-control/roles?page=3");
  });

  it("encodes a roleId that would otherwise change the path", async () => {
    const calls: Recorded[] = [];
    const api = jsonApi(calls, { data: role });

    await api.getRole("role/1");
    await api.getRolePermissions("role/1");

    expect(calls.map((call) => call.url)).toEqual([
      "http://localhost:5000/api/access-control/roles/role%2F1",
      "http://localhost:5000/api/access-control/roles/role%2F1/permissions"
    ]);
  });

  it("sends no body on activate and deactivate, which take none", async () => {
    const calls: Recorded[] = [];
    const api = jsonApi(calls, { data: role });

    await api.activateRole("role-1");
    await api.deactivateRole("role-1");

    expect(calls.map((call) => call.body)).toEqual([null, null]);
  });
});

describe("roles", () => {
  it("keeps the pagination block a pager is rendered from", async () => {
    const api = jsonApi([], { data: [role], pagination: { page: 2, limit: 20, total: 25, totalPages: 2 } });

    const result = await api.listRoles({ page: 2 });

    expect(result.pagination).toEqual({ page: 2, limit: 20, total: 25, totalPages: 2 });
    expect(result.data[0]?.roleName).toBe("Support Lead");
  });

  it("unwraps a created role from the 201 envelope", async () => {
    const api = jsonApi([], { data: role }, 201);

    const created = await api.createRole({ roleName: "Support Lead", mappedMainRole: "SupportLead" });

    expect(created.aiRoleId).toBe("role-1");
    expect(created.isActive).toBe(true);
  });

  it("reports a reserved predefined name as a 409 carrying the backend's message", async () => {
    const api = jsonApi(
      [],
      {
        success: false,
        message: '"Admin" is a predefined role name and cannot be used for a custom AI role.',
        error: { code: "CONFLICT" }
      },
      409
    );

    await expect(api.createRole({ roleName: "Admin", mappedMainRole: "Admin" })).rejects.toMatchObject({
      code: "CONFLICT",
      status: 409,
      // A conflict carries no `fields`; the message is what the form renders.
      fields: null
    });
  });

  it("reports a duplicate active mapping as a 409", async () => {
    const api = jsonApi(
      [],
      {
        success: false,
        message: 'An active AI role is already mapped to "SupportLead" for this company.',
        error: { code: "CONFLICT" }
      },
      409
    );

    await expect(api.activateRole("role-1")).rejects.toBeInstanceOf(ApiError);
  });

  it("reports an empty update body as the backend's validation error", async () => {
    const api = jsonApi(
      [],
      {
        success: false,
        message: "Validation failed.",
        error: { code: "VALIDATION_ERROR", fields: { body: "At least one field must be provided." } }
      },
      400
    );

    await expect(api.updateRole("role-1", {})).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
      fields: { body: "At least one field must be provided." }
    });
  });
});

describe("permissions", () => {
  it("returns the vocabulary as a flat array, the only source of that list", async () => {
    const api = jsonApi([], { data: ["chat:conversation:create", "analytics:view", "role:view"] });

    const permissions = await api.listAvailablePermissions();

    expect(permissions).toEqual(["chat:conversation:create", "analytics:view", "role:view"]);
  });

  it("reads a never-configured role as an empty set with null timestamps", async () => {
    const api = jsonApi([], { data: { roleId: "role-1", permissions: [], createdAt: null, updatedAt: null } });

    const result = await api.getRolePermissions("role-1");

    expect(result.permissions).toEqual([]);
    expect(result.createdAt).toBeNull();
  });

  it("sends the complete set, since the backend replaces rather than merges", async () => {
    const calls: Recorded[] = [];
    const api = jsonApi(calls, { data: { roleId: "role-1", permissions: [], createdAt: null, updatedAt: null } });

    await api.updateRolePermissions("role-1", { permissions: ["analytics:view", "role:view"] });

    expect(calls[0]?.body).toBe(JSON.stringify({ permissions: ["analytics:view", "role:view"] }));
  });

  it("sends an empty array as a real revocation rather than omitting the field", async () => {
    const calls: Recorded[] = [];
    const api = jsonApi(calls, { data: { roleId: "role-1", permissions: [], createdAt: null, updatedAt: null } });

    await api.updateRolePermissions("role-1", { permissions: [] });

    expect(calls[0]?.body).toBe(JSON.stringify({ permissions: [] }));
  });

  it("surfaces an unknown permission as a field-level validation error", async () => {
    const api = jsonApi(
      [],
      {
        success: false,
        message: "Unknown permission.",
        error: { code: "VALIDATION_ERROR", fields: { "body.permissions.0": "Unknown permission" } }
      },
      400
    );

    await expect(api.updateRolePermissions("role-1", { permissions: ["nope"] })).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
      status: 400
    });
  });
});

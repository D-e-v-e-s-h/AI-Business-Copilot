import { describe, expect, it } from "vitest";
import { ApiError } from "@copilot/api-client";

import { conflictFieldOf, emptyRoleFormValues, toCreateRoleRequest, toUpdateRoleRequest } from "./role-form";
import { groupLabel, groupOf, groupPermissions } from "./permission-group";

/**
 * Milestone 48 exported `conflictFieldOf` and the grouping helpers pure and
 * left them untested.
 *
 * `conflictFieldOf` is the interesting one: a 409 is a bare `AppError` with no
 * `fields`, so the only way to attribute it to an input without parsing the
 * backend's English is to match the quoted value against what was just
 * submitted. When that is ambiguous it must stay a form-level message rather
 * than guess.
 */

const conflict = (message: string): ApiError =>
  new ApiError({ message, code: "CONFLICT", status: 409, requestId: "req_1" });

describe("conflictFieldOf", () => {
  const values = { roleName: "Ops Lead", mappedMainRole: "ops_lead" };

  it("attributes a quoted role name to roleName", () => {
    expect(conflictFieldOf(conflict('A role named "Ops Lead" already exists.'), values)).toBe("roleName");
  });

  it("attributes a quoted main role to mappedMainRole", () => {
    expect(conflictFieldOf(conflict('An active role is already mapped to "ops_lead".'), values)).toBe(
      "mappedMainRole"
    );
  });

  it("stays form-level when the quote matches both, because the two were given the same value", () => {
    expect(conflictFieldOf(conflict('"same" is taken.'), { roleName: "same", mappedMainRole: "same" })).toBeNull();
  });

  it("stays form-level when the quote matches neither", () => {
    expect(conflictFieldOf(conflict('"Something Else" is reserved.'), values)).toBeNull();
  });

  it("stays form-level when the message quotes nothing", () => {
    expect(conflictFieldOf(conflict("Conflict"), values)).toBeNull();
  });

  it("never matches an empty field against an empty quote", () => {
    expect(conflictFieldOf(conflict('"" is invalid.'), { roleName: "", mappedMainRole: "" })).toBeNull();
  });

  it("ignores anything that is not a 409", () => {
    const validation = new ApiError({
      message: 'A role named "Ops Lead" already exists.',
      code: "VALIDATION_ERROR",
      status: 400,
      requestId: "req_1"
    });

    expect(conflictFieldOf(validation, values)).toBeNull();
    expect(conflictFieldOf(new Error('"Ops Lead"'), values)).toBeNull();
    expect(conflictFieldOf(null, values)).toBeNull();
  });

  it("finds the value among several quotes in one message", () => {
    expect(conflictFieldOf(conflict('Either "admin" or "Ops Lead" is already in use.'), values)).toBe("roleName");
  });
});

describe("toUpdateRoleRequest", () => {
  const initial = { roleName: "Ops Lead", mappedMainRole: "ops_lead" };

  it("sends nothing when nothing changed — the backend refuses a no-op body", () => {
    expect(toUpdateRoleRequest(initial, initial)).toEqual({});
  });

  it("sends only the field that changed", () => {
    expect(toUpdateRoleRequest({ ...initial, roleName: "Operations Lead" }, initial)).toEqual({
      roleName: "Operations Lead"
    });
  });

  it("never carries isActive — activation has its own routes and its own permissions", () => {
    expect(toUpdateRoleRequest({ ...initial, mappedMainRole: "ops" }, initial)).not.toHaveProperty("isActive");
  });
});

describe("toCreateRoleRequest", () => {
  it("sends both fields as typed, validating nothing locally", () => {
    expect(toCreateRoleRequest({ roleName: "  Ops  ", mappedMainRole: "ops" })).toEqual({
      roleName: "  Ops  ",
      mappedMainRole: "ops"
    });
  });

  it("starts empty", () => {
    expect(emptyRoleFormValues).toEqual({ roleName: "", mappedMainRole: "" });
  });
});

describe("permission grouping", () => {
  it("groups on the prefix before the first colon", () => {
    expect(groupOf("chat:conversation:create")).toBe("chat");
    expect(groupOf("integration:view")).toBe("integration");
  });

  it("makes a permission with no colon its own group rather than dropping it", () => {
    expect(groupOf("admin")).toBe("admin");
  });

  it("preserves the backend's own order — groups by first appearance, members as listed", () => {
    expect(groupPermissions(["report:view", "integration:view", "report:create", "integration:update"])).toEqual([
      { group: "report", permissions: ["report:view", "report:create"] },
      { group: "integration", permissions: ["integration:view", "integration:update"] }
    ]);
  });

  it("keeps a group this frontend has never heard of", () => {
    expect(groupPermissions(["brand-new:thing"])).toEqual([
      { group: "brand-new", permissions: ["brand-new:thing"] }
    ]);
  });

  it("labels a hyphenated group for display without rewriting the value", () => {
    expect(groupLabel("report-settings")).toBe("Report settings");
    expect(groupLabel("chat")).toBe("Chat");
  });
});

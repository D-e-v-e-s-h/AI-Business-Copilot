import { describe, expect, it } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { AiRole } from "@copilot/types";

import { createApiStub, fails, forbidden, ok, paged } from "../../test/api-stub";
import { renderWithProviders } from "../../test/harness";
import { AccessControlWorkspace } from "./access-control-workspace";

/**
 * Access Control is the first section where a 403 is **partial**: roles and
 * permissions are two resources behind two permission families, so a reader can
 * hold `role:view` without `permission:view`. Each panel has to name the
 * permission actually missing rather than describing the section as a whole,
 * and neither may mask the other.
 *
 * It is also where Milestone 48 found a detail panel that was not keyed by
 * role, so one role's conflict message stayed on screen over the next.
 */

const ROLES_PATH = "/api/access-control/roles";
const VOCABULARY_PATH = "/api/access-control/permissions";

const role = (id: string, name: string): AiRole => ({
  aiRoleId: id,
  roleName: name,
  mappedMainRole: name.toLowerCase().replace(/ /g, "_"),
  isActive: true,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-02-01T00:00:00.000Z"
});

const ROLE_A = role("role_a", "Ops Lead");
const ROLE_B = role("role_b", "Support");

const VOCABULARY = ["integration:view", "report:view"];

const permissionsFor = (roleId: string, permissions: string[]) =>
  ok({ roleId, permissions, createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-02-01T00:00:00.000Z" });

/** Every route the section reads, answered successfully. */
const workingStub = () =>
  createApiStub()
    .get(ROLES_PATH, paged([ROLE_A, ROLE_B], { total: 2 }))
    .get(`${ROLES_PATH}/role_a`, ok(ROLE_A))
    .get(`${ROLES_PATH}/role_b`, ok(ROLE_B))
    .get(VOCABULARY_PATH, ok(VOCABULARY))
    .get(`${ROLES_PATH}/role_a/permissions`, permissionsFor("role_a", ["integration:view"]))
    .get(`${ROLES_PATH}/role_b/permissions`, permissionsFor("role_b", []));

describe("the listing", () => {
  it("sends no isActive parameter for 'Any' and the literal value otherwise", async () => {
    const stub = workingStub();

    renderWithProviders(<AccessControlWorkspace />, { stub });
    await screen.findByText("Ops Lead");

    expect(stub.callsTo("GET", ROLES_PATH)[0]?.query).toEqual({ page: "1", limit: "20" });

    await userEvent.selectOptions(screen.getByLabelText(/State/), "false");

    await waitFor(() => {
      expect(stub.callsTo("GET", ROLES_PATH).at(-1)?.query).toMatchObject({ isActive: "false", page: "1" });
    });
  });

  it("says predefined roles are built in, without naming any of them", async () => {
    const stub = workingStub();

    renderWithProviders(<AccessControlWorkspace />, { stub });
    await screen.findByText("Ops Lead");

    // A frontend copy of those names would be a second source of truth for a
    // rule only the backend can enforce.
    expect(screen.getByText(/not shown or editable here/)).toBeInTheDocument();
    for (const predefined of ["Super Admin", "Admin", "Manager", "Employee"]) {
      expect(screen.queryByText(predefined)).not.toBeInTheDocument();
    }
  });

  it("offers no delete anywhere — deactivation is the off switch", async () => {
    const stub = workingStub();

    renderWithProviders(<AccessControlWorkspace />, { stub });
    await screen.findByText("Ops Lead");

    await userEvent.click(screen.getAllByRole("button", { name: "Manage" })[0]!);
    await screen.findByRole("heading", { name: "Ops Lead" });

    expect(screen.queryByRole("button", { name: /delete/i })).not.toBeInTheDocument();
  });
});

describe("a partial 403", () => {
  it("refuses only the matrix when permission:view is missing, leaving the roles working", async () => {
    const stub = workingStub()
      .get(VOCABULARY_PATH, forbidden())
      .get(`${ROLES_PATH}/role_a/permissions`, forbidden());

    renderWithProviders(<AccessControlWorkspace />, { stub });
    await screen.findByText("Ops Lead");

    await userEvent.click(screen.getAllByRole("button", { name: "Manage" })[0]!);

    expect(await screen.findByText("Your role does not include permission:view")).toBeInTheDocument();
    // The role itself still loaded and is still editable.
    expect(screen.getByRole("heading", { name: "Ops Lead" })).toBeInTheDocument();
    expect(screen.queryByText("Your role does not include role:view")).not.toBeInTheDocument();
  });

  it("names role:view when the listing itself is refused", async () => {
    const stub = workingStub().get(ROLES_PATH, forbidden());

    renderWithProviders(<AccessControlWorkspace />, { stub });

    expect(await screen.findByText("Your role does not include role:view")).toBeInTheDocument();
    expect(screen.queryByText("Could not load roles")).not.toBeInTheDocument();
  });

  it("reports a non-403 listing failure with the backend's own message instead", async () => {
    const stub = workingStub().get(ROLES_PATH, fails(429, "RATE_LIMITED", "Too many requests."));

    renderWithProviders(<AccessControlWorkspace />, { stub });

    expect(await screen.findByText("Could not load roles")).toBeInTheDocument();
    expect(screen.getByText("Too many requests.")).toBeInTheDocument();
  });
});

describe("switching roles", () => {
  it("does not carry one role's unsaved permission edit onto the next", async () => {
    const stub = workingStub();

    renderWithProviders(<AccessControlWorkspace />, { stub });
    await screen.findByText("Ops Lead");

    await userEvent.click(screen.getAllByRole("button", { name: "Manage" })[0]!);
    await screen.findByRole("checkbox", { name: "report:view" });

    await userEvent.click(screen.getByRole("checkbox", { name: "report:view" }));
    expect(screen.getByText("Unsaved changes")).toBeInTheDocument();

    // The detail panel is keyed by role, so this is a remount, not a re-render.
    await userEvent.click(screen.getByRole("button", { name: "Manage" }));
    await screen.findByRole("heading", { name: "Support" });

    await waitFor(() => {
      expect(screen.queryByText("Unsaved changes")).not.toBeInTheDocument();
    });
    expect((screen.getByRole("checkbox", { name: "report:view" }) as HTMLInputElement).checked).toBe(false);
    expect((screen.getByRole("checkbox", { name: "integration:view" }) as HTMLInputElement).checked).toBe(false);
  });

  it("does not carry one role's conflict message onto the next", async () => {
    const stub = workingStub().patch(`${ROLES_PATH}/role_a`, fails(409, "CONFLICT", 'A role named "Support" already exists.'));

    renderWithProviders(<AccessControlWorkspace />, { stub });
    await screen.findByText("Ops Lead");

    await userEvent.click(screen.getAllByRole("button", { name: "Manage" })[0]!);
    const nameInput = await screen.findByLabelText(/Role name/);

    await userEvent.clear(nameInput);
    await userEvent.type(nameInput, "Support");
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));

    expect(await screen.findByText('A role named "Support" already exists.')).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Manage" }));
    await screen.findByRole("heading", { name: "Support" });

    expect(screen.queryByText('A role named "Support" already exists.')).not.toBeInTheDocument();
  });

  it("clears a selection the backend can no longer resolve", async () => {
    // Another administrator can change a role between this reader listing it
    // and opening it, which is why the detail is refetched by id.
    const stub = workingStub().get(`${ROLES_PATH}/role_a`, fails(404, "NOT_FOUND", "Not found"));

    renderWithProviders(<AccessControlWorkspace />, { stub });
    await screen.findByText("Ops Lead");

    await userEvent.click(screen.getAllByRole("button", { name: "Manage" })[0]!);

    expect(await screen.findByText("Select a role to edit it and manage its permissions.")).toBeInTheDocument();
  });
});

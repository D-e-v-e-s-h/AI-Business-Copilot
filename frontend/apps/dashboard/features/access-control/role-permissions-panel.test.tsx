import { describe, expect, it } from "vitest";
import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { AiRole } from "@copilot/types";

import { createApiStub, forbidden, ok } from "../../test/api-stub";
import { CommitRecorder, recordCommits } from "../../test/commit-probe";
import { renderWithProviders } from "../../test/harness";
import { RolePermissionsPanel } from "./role-permissions-panel";

/**
 * The permission matrix — the panel where Milestone 48's review found the two
 * worst defects in the section: a selection re-seeded from array *identity*, so
 * an identical background refetch discarded an edit in progress, and a seed
 * placed in a `useEffect`, which showed a frame of every box unchecked under an
 * "Unsaved changes" marker over a form nobody had touched.
 */

const VOCABULARY_PATH = "/api/access-control/permissions";
const ROLE_PERMISSIONS_PATH = "/api/access-control/roles/role_1/permissions";

const role: AiRole = {
  aiRoleId: "role_1",
  roleName: "Ops Lead",
  mappedMainRole: "ops_lead",
  isActive: true,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-02-01T00:00:00.000Z"
};

const VOCABULARY = ["integration:view", "integration:update", "report:view", "notification:view"];

const rolePermissions = (permissions: string[], updatedAt: string | null = "2026-02-01T00:00:00.000Z") =>
  ok({ roleId: "role_1", permissions, createdAt: updatedAt, updatedAt });

const checkbox = (permission: string): HTMLInputElement =>
  screen.getByRole("checkbox", { name: permission }) as HTMLInputElement;

describe("seeding the selection", () => {
  it("has the stored permissions checked in the very first commit that shows them", async () => {
    const stub = createApiStub()
      .get(VOCABULARY_PATH, ok(VOCABULARY))
      .get(ROLE_PERMISSIONS_PATH, rolePermissions(["integration:view", "report:view"]));

    const { frames, onCommit } = recordCommits(() => {
      const boxes = document.querySelectorAll<HTMLInputElement>('input[type="checkbox"]');

      if (boxes.length === 0) {
        return null;
      }

      return {
        checked: [...boxes].filter((box) => box.checked).length,
        dirtyMarker: document.body.textContent?.includes("Unsaved changes") ?? false
      };
    });

    renderWithProviders(
      <CommitRecorder onCommit={onCommit}>
        <RolePermissionsPanel role={role} />
      </CommitRecorder>,
      { stub }
    );

    await screen.findByRole("checkbox", { name: "integration:view" });

    // Seeded during render: the first frame that had checkboxes in it already
    // had the right ones ticked, and never claimed an unsaved edit. An effect
    // would have committed the empty selection first.
    expect(frames[0]).toEqual({ checked: 2, dirtyMarker: false });
  });

  it("marks nothing dirty when the panel has just loaded", async () => {
    const stub = createApiStub()
      .get(VOCABULARY_PATH, ok(VOCABULARY))
      .get(ROLE_PERMISSIONS_PATH, rolePermissions(["integration:view"]));

    renderWithProviders(<RolePermissionsPanel role={role} />, { stub });

    await screen.findByRole("checkbox", { name: "integration:view" });

    expect(checkbox("integration:view").checked).toBe(true);
    expect(checkbox("report:view").checked).toBe(false);
    expect(screen.queryByText("Unsaved changes")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save permissions" })).toBeDisabled();
  });

  it("keeps an edit in progress through an identical background refetch", async () => {
    // The response is a new array every time. Keying the seed on identity would
    // throw the reader's edit away for no reason at all.
    const stub = createApiStub()
      .get(VOCABULARY_PATH, ok(VOCABULARY))
      .get(ROLE_PERMISSIONS_PATH, () => rolePermissions(["integration:view"]));

    const { queryClient } = renderWithProviders(<RolePermissionsPanel role={role} />, { stub });
    await screen.findByRole("checkbox", { name: "report:view" });

    await userEvent.click(checkbox("report:view"));
    expect(screen.getByText("Unsaved changes")).toBeInTheDocument();

    await act(async () => {
      await queryClient.invalidateQueries();
    });

    expect(checkbox("report:view").checked).toBe(true);
    expect(screen.getByText("Unsaved changes")).toBeInTheDocument();
  });

  it("re-seeds when the stored set genuinely changed, so a stale edit is not saved over somebody else's", async () => {
    let stored = ["integration:view"];
    const stub = createApiStub()
      .get(VOCABULARY_PATH, ok(VOCABULARY))
      .get(ROLE_PERMISSIONS_PATH, () => rolePermissions(stored));

    const { queryClient } = renderWithProviders(<RolePermissionsPanel role={role} />, { stub });
    await screen.findByRole("checkbox", { name: "report:view" });

    await userEvent.click(checkbox("report:view"));
    expect(checkbox("report:view").checked).toBe(true);

    // Another administrator changes the role underneath this reader.
    stored = ["integration:view", "notification:view"];
    await act(async () => {
      await queryClient.invalidateQueries();
    });

    await waitFor(() => {
      expect(checkbox("notification:view").checked).toBe(true);
    });
    expect(checkbox("report:view").checked).toBe(false);
    expect(screen.queryByText("Unsaved changes")).not.toBeInTheDocument();
  });
});

describe("saving", () => {
  it("sends the whole set in the vocabulary's own order, not just what changed", async () => {
    const stub = createApiStub()
      .get(VOCABULARY_PATH, ok(VOCABULARY))
      .get(ROLE_PERMISSIONS_PATH, rolePermissions(["report:view"]))
      .patch(ROLE_PERMISSIONS_PATH, rolePermissions(["integration:view", "report:view"]));

    renderWithProviders(<RolePermissionsPanel role={role} />, { stub });
    await screen.findByRole("checkbox", { name: "integration:view" });

    await userEvent.click(checkbox("integration:view"));
    await userEvent.click(screen.getByRole("button", { name: "Save permissions" }));

    await waitFor(() => {
      expect(stub.callsTo("PATCH", ROLE_PERMISSIONS_PATH)).toHaveLength(1);
    });

    // Ordered as the vocabulary is, so a saved set reads back as presented.
    expect(stub.callsTo("PATCH", ROLE_PERMISSIONS_PATH)[0]?.body).toEqual({
      permissions: ["integration:view", "report:view"]
    });
  });

  it("sends an empty array when everything is cleared — a real revocation, not a no-op", async () => {
    const stub = createApiStub()
      .get(VOCABULARY_PATH, ok(VOCABULARY))
      .get(ROLE_PERMISSIONS_PATH, rolePermissions(["integration:view", "report:view"]))
      .patch(ROLE_PERMISSIONS_PATH, rolePermissions([]));

    renderWithProviders(<RolePermissionsPanel role={role} />, { stub });
    await screen.findByRole("button", { name: "Clear all" });

    await userEvent.click(screen.getByRole("button", { name: "Clear all" }));
    await userEvent.click(screen.getByRole("button", { name: "Save permissions" }));

    await waitFor(() => {
      expect(stub.callsTo("PATCH", ROLE_PERMISSIONS_PATH)[0]?.body).toEqual({ permissions: [] });
    });
  });

  it("restores the stored set on Discard without sending anything", async () => {
    const stub = createApiStub()
      .get(VOCABULARY_PATH, ok(VOCABULARY))
      .get(ROLE_PERMISSIONS_PATH, rolePermissions(["integration:view"]));

    renderWithProviders(<RolePermissionsPanel role={role} />, { stub });
    await screen.findByRole("checkbox", { name: "report:view" });

    await userEvent.click(checkbox("report:view"));
    await userEvent.click(screen.getByRole("button", { name: "Discard changes" }));

    expect(checkbox("report:view").checked).toBe(false);
    expect(screen.queryByText("Unsaved changes")).not.toBeInTheDocument();
    expect(stub.callsTo("PATCH", ROLE_PERMISSIONS_PATH)).toHaveLength(0);
  });

  it("says on screen that saving replaces the whole set", async () => {
    const stub = createApiStub()
      .get(VOCABULARY_PATH, ok(VOCABULARY))
      .get(ROLE_PERMISSIONS_PATH, rolePermissions([]));

    renderWithProviders(<RolePermissionsPanel role={role} />, { stub });

    expect(await screen.findByText(/Anything left unchecked is revoked/)).toBeInTheDocument();
  });
});

describe("the vocabulary", () => {
  it("renders every permission the backend returned, grouped by its own prefix", async () => {
    const stub = createApiStub()
      .get(VOCABULARY_PATH, ok([...VOCABULARY, "brand-new:permission"]))
      .get(ROLE_PERMISSIONS_PATH, rolePermissions([]));

    renderWithProviders(<RolePermissionsPanel role={role} />, { stub });

    // A permission added server-side appears with no frontend change, under a
    // group this dashboard has never heard of.
    expect(await screen.findByRole("checkbox", { name: "brand-new:permission" })).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Brand new" })).toBeInTheDocument();
    expect(screen.getByText("0 of 5 selected")).toBeInTheDocument();
  });

  it("explains a role that has never been configured rather than treating it as an error", async () => {
    const stub = createApiStub()
      .get(VOCABULARY_PATH, ok(VOCABULARY))
      .get(ROLE_PERMISSIONS_PATH, rolePermissions([], null));

    renderWithProviders(<RolePermissionsPanel role={role} />, { stub });

    expect(await screen.findByText(/never been given permissions/)).toBeInTheDocument();
  });
});

describe("failures", () => {
  it("names permission:view when the vocabulary is refused", async () => {
    const stub = createApiStub()
      .get(VOCABULARY_PATH, forbidden())
      .get(ROLE_PERMISSIONS_PATH, rolePermissions([]));

    renderWithProviders(<RolePermissionsPanel role={role} />, { stub });

    expect(await screen.findByText("Your role does not include permission:view")).toBeInTheDocument();
  });

  it("names permission:view when this role's own set is refused", async () => {
    const stub = createApiStub()
      .get(VOCABULARY_PATH, ok(VOCABULARY))
      .get(ROLE_PERMISSIONS_PATH, forbidden());

    renderWithProviders(<RolePermissionsPanel role={role} />, { stub });

    expect(await screen.findByText("Your role does not include permission:view")).toBeInTheDocument();
  });
});

"use client";

import { useCallback, useState } from "react";
import { Card, tokens } from "@copilot/ui";

import { CreateRoleDialog } from "./create-role-dialog";
import { PredefinedRolesNote } from "./predefined-roles-note";
import { RoleDetailPanel } from "./role-detail-panel";
import { RolesList } from "./roles-list";

/**
 * Access Control — the company's custom AI roles and what each of them grants.
 *
 * This is the management half of the RBAC every other section depends on: a 403
 * anywhere else in this dashboard is decided by a role configured here. It
 * manages **custom roles only** — the six predefined roles are immutable
 * backend constants with no document, excluded from the listing by the backend
 * itself, and their names are reserved.
 *
 * The selected role lives here rather than in the list, so the detail panel
 * survives paging and filtering underneath it.
 */
export const AccessControlWorkspace = () => {
  const [selectedRoleId, setSelectedRoleId] = useState("");
  const [creating, setCreating] = useState(false);

  // Stable identity: the detail panel calls this from an effect when its role
  // stops resolving, and a new function each render would re-run that effect.
  const clearSelection = useCallback(() => {
    setSelectedRoleId("");
  }, []);

  return (
    <div style={{ display: "grid", gap: tokens.space(5), fontFamily: tokens.font.family }}>
      <h1 style={{ margin: 0, fontSize: tokens.font.size.xl }}>Access Control</h1>

      <PredefinedRolesNote />

      <RolesList
        selectedRoleId={selectedRoleId}
        onSelect={setSelectedRoleId}
        onCreate={() => {
          setCreating(true);
        }}
      />

      {selectedRoleId === "" ? (
        <Card description="Select a role to edit it and manage its permissions." />
      ) : (
        // Remounts per role, so one role's edit, conflict message, pending
        // mutation and unsaved permission selection never carry onto the next.
        <RoleDetailPanel key={selectedRoleId} roleId={selectedRoleId} onMissing={clearSelection} />
      )}

      <CreateRoleDialog
        open={creating}
        onClose={() => {
          setCreating(false);
        }}
        onCreated={setSelectedRoleId}
      />
    </div>
  );
};

"use client";

import { useEffect } from "react";
import { Badge, Card, tokens } from "@copilot/ui";

import { useRole } from "../../hooks/use-roles";
import { useUpdateRole } from "../../hooks/use-role-mutations";
import { AccessControlError, isNotFound } from "./access-control-states";
import { RoleActions } from "./role-actions";
import { RoleForm, toUpdateRoleRequest } from "./role-form";
import { RolePermissionsPanel } from "./role-permissions-panel";

/**
 * The selected role: its details, its lifecycle actions and its permissions.
 *
 * The role is refetched by id rather than taken from the listing row, and that
 * is what makes a stale selection recoverable — another administrator can
 * change or remove a role between this reader listing it and opening it, and a
 * 404 here clears the selection instead of leaving a detail panel open over a
 * role that is not there.
 */
export interface RoleDetailPanelProps {
  roleId: string;
  onMissing: () => void;
}

export const RoleDetailPanel = ({ roleId, onMissing }: RoleDetailPanelProps) => {
  const { data: role, error, isPending } = useRole(roleId);
  const updateRole = useUpdateRole(roleId);

  // A selection that no longer resolves is dropped rather than reported: the
  // listing beside it is already the answer to "what happened to it".
  useEffect(() => {
    if (isNotFound(error)) {
      onMissing();
    }
  }, [error, onMissing]);

  if (error) {
    return isNotFound(error) ? (
      <Card
        title="That role is no longer available"
        description="It may have been changed by another administrator. Pick a role from the list."
      />
    ) : (
      <AccessControlError
        title="Could not load this role"
        error={error}
        permission="role:view"
        what="Viewing roles"
      />
    );
  }

  if (isPending) {
    return <Card description="Loading role…" />;
  }

  const initialValues = { roleName: role.roleName, mappedMainRole: role.mappedMainRole };

  return (
    <div style={{ display: "grid", gap: tokens.space(4) }}>
      <Card title={role.roleName}>
        <div style={{ display: "grid", gap: tokens.space(4) }}>
          <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: tokens.space(3) }}>
            <Badge tone={role.isActive ? "success" : "neutral"}>{role.isActive ? "ACTIVE" : "INACTIVE"}</Badge>
            <span style={{ fontSize: tokens.font.size.md, color: tokens.color.textMuted }}>
              Mapped to <code>{role.mappedMainRole}</code>
            </span>
            <span style={{ fontSize: tokens.font.size.sm, color: tokens.color.textMuted }}>
              Updated {new Date(role.updatedAt).toLocaleString()}
            </span>
          </div>

          <RoleActions role={role} />

          <RoleForm
            mode="edit"
            initialValues={initialValues}
            submitting={updateRole.isPending}
            error={updateRole.error}
            onSubmit={(values) => {
              // Only what changed: the backend rejects a body that changes
              // nothing rather than accepting it as a no-op.
              updateRole.mutate(toUpdateRoleRequest(values, initialValues));
            }}
          />
        </div>
      </Card>

      <RolePermissionsPanel role={role} />
    </div>
  );
};

"use client";

import { Button, tokens } from "@copilot/ui";
import { ApiError } from "@copilot/api-client";
import type { AiRole } from "@copilot/types";

import { useActivateRole, useDeactivateRole } from "../../hooks/use-role-mutations";

/**
 * The two lifecycle routes. There is no third: the backend defines no delete
 * row and the permission matrix has no `role:delete`, so deactivation is the
 * off switch and the copy says so rather than offering a removal the API has no
 * way to perform.
 *
 * Activation is the one that can conflict — only one active role per mapped
 * main role — and a 409 is kept on screen beside the button rather than
 * toasted, because it explains why the switch did not move.
 */
export const RoleActions = ({ role }: { role: AiRole }) => {
  const activate = useActivateRole();
  const deactivate = useDeactivateRole();

  const busy = activate.isPending || deactivate.isPending;
  const conflict = activate.error instanceof ApiError && activate.error.status === 409 ? activate.error.message : null;

  return (
    <div style={{ display: "grid", gap: tokens.space(2) }}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: tokens.space(2) }}>
        {role.isActive ? (
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() => {
              deactivate.mutate(role.aiRoleId);
            }}
          >
            {deactivate.isPending ? "Deactivating…" : "Deactivate"}
          </Button>
        ) : (
          <Button
            disabled={busy}
            onClick={() => {
              activate.mutate(role.aiRoleId);
            }}
          >
            {activate.isPending ? "Activating…" : "Activate"}
          </Button>
        )}
      </div>

      {conflict === null ? null : (
        <p style={{ margin: 0, fontSize: tokens.font.size.md, color: tokens.color.danger }}>{conflict}</p>
      )}

      <p style={{ margin: 0, fontSize: tokens.font.size.sm, color: tokens.color.textMuted }}>
        {role.isActive
          ? `Active: anyone whose main application role is "${role.mappedMainRole}" gets this role's permissions.`
          : `Inactive: "${role.mappedMainRole}" falls back to its built-in permissions. Roles cannot be deleted.`}
      </p>
    </div>
  );
};

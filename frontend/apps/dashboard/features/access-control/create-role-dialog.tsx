"use client";

import { Dialog } from "@copilot/ui";

import { useCreateRole } from "../../hooks/use-role-mutations";
import { RoleForm, emptyRoleFormValues, toCreateRoleRequest } from "./role-form";

export interface CreateRoleDialogProps {
  open: boolean;
  onClose: () => void;
  /** The new role is selected straight away: it has no permissions until some are granted. */
  onCreated: (roleId: string) => void;
}

export const CreateRoleDialog = ({ open, onClose, onCreated }: CreateRoleDialogProps) => {
  const createRole = useCreateRole();

  if (!open) {
    return null;
  }

  return (
    <Dialog open={open} title="New custom role" onClose={onClose}>
      <RoleForm
        // Remounts on each open, so a cancelled draft — and the conflict message
        // it may have collected — is not still there the next time.
        key={open ? "open" : "closed"}
        mode="create"
        initialValues={emptyRoleFormValues}
        submitting={createRole.isPending}
        error={createRole.error}
        onCancel={onClose}
        onSubmit={(values) => {
          createRole.mutate(toCreateRoleRequest(values), {
            onSuccess: (role) => {
              onClose();
              onCreated(role.aiRoleId);
            }
          });
        }}
      />
    </Dialog>
  );
};

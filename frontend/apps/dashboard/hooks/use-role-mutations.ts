"use client";

import { useMutation, useQueryClient, type UseMutationResult } from "@tanstack/react-query";
import { ApiError } from "@copilot/api-client";
import type {
  AiRole,
  CreateAiRoleRequest,
  RolePermissions,
  UpdateAiRoleRequest,
  UpdateRolePermissionsRequest
} from "@copilot/types";

import { useToast } from "../providers/toast-provider";
import { queryKeys } from "./query-keys";
import { useAccessControlApi } from "./use-access-control-api";
import { isValidationError, toErrorMessage } from "./use-application-mutations";

/**
 * The write half of Access Control — five of the nine routes. There is no
 * delete: the backend defines no delete row and the permission matrix has no
 * `role:delete`, so deactivation is the off switch.
 *
 * Two things are handled once here rather than at each call site: every success
 * invalidates the caches the change actually affects, and every failure becomes
 * a toast carrying the backend's own message and the request id it logged the
 * failure under.
 *
 * **Two kinds of failure are excluded from that toast**, because the form
 * renders them against the field that caused them and a toast would say the
 * same thing twice in the less useful place: a `VALIDATION_ERROR`, as
 * everywhere else in this dashboard, and a `CONFLICT` — the reserved predefined
 * name, the duplicate role name and the duplicate active mapping are all things
 * the person can fix in the field they are looking at.
 */

export const isConflictError = (error: unknown): error is ApiError =>
  error instanceof ApiError && error.status === 409;

const requestIdOf = (error: unknown): string | null => (error instanceof ApiError ? error.requestId : null);

const useAccessControlMutation = <TVariables, TResult>(
  mutationFn: (variables: TVariables) => Promise<TResult>,
  options: {
    successMessage?: (result: TResult, variables: TVariables) => string | null;
    /** Extra keys to invalidate beyond the role listing and detail. */
    invalidate?: (result: TResult, variables: TVariables) => readonly unknown[][];
    /**
     * Defaults to true. False for a write that changes no role document — a
     * permission save would otherwise refetch the listing and the detail to be
     * told exactly what is already on screen.
     */
    invalidateRoles?: boolean;
  } = {}
): UseMutationResult<TResult, unknown, TVariables> => {
  const queryClient = useQueryClient();
  const { showToast } = useToast();

  return useMutation({
    mutationFn,
    onSuccess: async (result, variables) => {
      // Every role write can change the listing (a rename, a remap, an
      // activation moves rows and changes what the filter matches) and the
      // detail, so the whole namespace goes.
      if (options.invalidateRoles !== false) {
        await queryClient.invalidateQueries({ queryKey: queryKeys.roles.all });
      }

      for (const key of options.invalidate?.(result, variables) ?? []) {
        await queryClient.invalidateQueries({ queryKey: key });
      }

      const message = options.successMessage?.(result, variables);

      if (message !== null && message !== undefined) {
        showToast({ tone: "success", message });
      }
    },
    onError: (error) => {
      if (isValidationError(error) || isConflictError(error)) {
        return;
      }

      showToast({ tone: "error", message: toErrorMessage(error), requestId: requestIdOf(error) });
    }
  });
};

export const useCreateRole = (): UseMutationResult<AiRole, unknown, CreateAiRoleRequest> => {
  const api = useAccessControlApi();

  return useAccessControlMutation(async (body: CreateAiRoleRequest) => api.createRole(body), {
    successMessage: (role) => `"${role.roleName}" was created. It has no permissions until you grant some.`
  });
};

export const useUpdateRole = (roleId: string): UseMutationResult<AiRole, unknown, UpdateAiRoleRequest> => {
  const api = useAccessControlApi();

  return useAccessControlMutation(async (body: UpdateAiRoleRequest) => api.updateRole(roleId, body), {
    successMessage: (role) => `"${role.roleName}" was updated.`
  });
};

export const useActivateRole = (): UseMutationResult<AiRole, unknown, string> => {
  const api = useAccessControlApi();

  return useAccessControlMutation(async (roleId: string) => api.activateRole(roleId), {
    successMessage: (role) => `"${role.roleName}" is now active for ${role.mappedMainRole}.`
  });
};

export const useDeactivateRole = (): UseMutationResult<AiRole, unknown, string> => {
  const api = useAccessControlApi();

  return useAccessControlMutation(async (roleId: string) => api.deactivateRole(roleId), {
    successMessage: (role) =>
      `"${role.roleName}" is now inactive. ${role.mappedMainRole} falls back to its built-in permissions.`
  });
};

export interface UpdateRolePermissionsVariables {
  roleId: string;
  body: UpdateRolePermissionsRequest;
}

/**
 * The complete new permission set, never a delta — the backend stores exactly
 * what it is sent.
 *
 * This is also the one mutation whose effect reaches beyond its own section: it
 * changes what every other section's 403 depends on. Nothing else is
 * invalidated for it, though, because permissions are enforced server-side per
 * request rather than cached in this client.
 */
export const useUpdateRolePermissions = (): UseMutationResult<
  RolePermissions,
  unknown,
  UpdateRolePermissionsVariables
> => {
  const api = useAccessControlApi();

  return useAccessControlMutation(
    async ({ roleId, body }: UpdateRolePermissionsVariables) => api.updateRolePermissions(roleId, body),
    {
      // The role document is untouched by a permission save, so only the
      // permission set is refetched.
      invalidateRoles: false,
      invalidate: (result) => [[...queryKeys.permissions.forRole(result.roleId)]],
      successMessage: (result) =>
        result.permissions.length === 0
          ? "Every permission was revoked for this role."
          : `${result.permissions.length} permission${result.permissions.length === 1 ? "" : "s"} saved.`
    }
  );
};

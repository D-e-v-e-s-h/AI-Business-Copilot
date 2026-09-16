import type {
  AiRole,
  ApiPaginatedResponse,
  CreateAiRoleRequest,
  ListAiRolesQuery,
  RolePermissions,
  UpdateAiRoleRequest,
  UpdateRolePermissionsRequest
} from "@copilot/types";

import type { ApiClient } from "../api-client";

/**
 * Feature API module for the Access Control APIs - the nine routes the backend
 * already exposes, and nothing more.
 *
 * Two absences are the backend's and are load-bearing rather than incidental.
 *
 * There is **no delete method**: the frozen table defines no delete row and the
 * permission matrix has no `role:delete`, so `deactivate` is the off switch.
 *
 * `listRoles` returns a company's **persisted** roles only. The six predefined
 * roles are immutable code constants with no document and no id, so they are
 * not listed here and cannot be fetched, renamed, remapped or given
 * permissions - claiming one of their names is answered 409.
 */

const BASE_PATH = "/api/access-control";

const rolePath = (roleId: string): string => `${BASE_PATH}/roles/${encodeURIComponent(roleId)}`;

export interface AccessControlApi {
  /** Custom roles for the caller's company. `envelope` mode keeps the pager's `pagination`. */
  listRoles(query?: ListAiRolesQuery): Promise<ApiPaginatedResponse<AiRole>>;
  /** 404 for an unknown id, and for another company's - indistinguishable by design. */
  getRole(roleId: string): Promise<AiRole>;
  /**
   * 201 on success. 409 when the name duplicates an existing role, when an
   * active role already holds that `mappedMainRole`, or when either value is
   * one of the reserved predefined role names.
   */
  createRole(body: CreateAiRoleRequest): Promise<AiRole>;
  /** At least one field required; same 409 conflicts as `createRole`. */
  updateRole(roleId: string, body: UpdateAiRoleRequest): Promise<AiRole>;
  /**
   * Idempotent for an already-active role; 409 when a *different* active role
   * already holds this role's `mappedMainRole`.
   */
  activateRole(roleId: string): Promise<AiRole>;
  /** Has no conflict case - only 404. */
  deactivateRole(roleId: string): Promise<AiRole>;
  /**
   * The closed permission vocabulary, as a flat array of strings.
   *
   * This is the **only** source of that list. It is deliberately not mirrored
   * into `@copilot/types`, so the checkboxes can never offer a permission the
   * backend would refuse, or omit one it has added.
   */
  listAvailablePermissions(): Promise<string[]>;
  /** `permissions: []` with null timestamps means the role has never been configured. */
  getRolePermissions(roleId: string): Promise<RolePermissions>;
  /** **Full replacement**: send the complete set. An omitted permission is revoked. */
  updateRolePermissions(roleId: string, body: UpdateRolePermissionsRequest): Promise<RolePermissions>;
}

export const createAccessControlApi = (client: ApiClient): AccessControlApi => ({
  listRoles: async (query = {}) =>
    client.request<ApiPaginatedResponse<AiRole>>(`${BASE_PATH}/roles`, {
      expect: "envelope",
      query: {
        // Undefined is dropped by the client, so "no filter" sends no parameter
        // at all rather than an empty one the strict DTO would reject. A boolean
        // is stringified to the literal "true"/"false" the backend expects.
        isActive: query.isActive,
        page: query.page,
        limit: query.limit
      }
    }),

  getRole: async (roleId) => client.request<AiRole>(rolePath(roleId)),

  createRole: async (body) => client.request<AiRole>(`${BASE_PATH}/roles`, { method: "POST", body }),

  updateRole: async (roleId, body) => client.request<AiRole>(rolePath(roleId), { method: "PATCH", body }),

  activateRole: async (roleId) => client.request<AiRole>(`${rolePath(roleId)}/activate`, { method: "PATCH" }),

  deactivateRole: async (roleId) => client.request<AiRole>(`${rolePath(roleId)}/deactivate`, { method: "PATCH" }),

  listAvailablePermissions: async () => client.request<string[]>(`${BASE_PATH}/permissions`),

  getRolePermissions: async (roleId) => client.request<RolePermissions>(`${rolePath(roleId)}/permissions`),

  updateRolePermissions: async (roleId, body) =>
    client.request<RolePermissions>(`${rolePath(roleId)}/permissions`, { method: "PATCH", body })
});

"use client";

import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import type { AiRole, ApiPaginatedResponse, ListAiRolesQuery, RolePermissions } from "@copilot/types";

import { queryKeys } from "./query-keys";
import { useAccessControlApi } from "./use-access-control-api";

/**
 * The read half of Access Control.
 *
 * Every hook here is scoped to the caller's own company by the backend, from
 * the verified JWT — no company parameter exists on any of these routes, and
 * none is passed.
 */

export const DEFAULT_ROLE_PAGE_SIZE = 20;

/**
 * A company's **custom** roles. The six predefined roles are immutable backend
 * constants with no document and are deliberately absent from this listing.
 */
export const useRoles = (query: ListAiRolesQuery): UseQueryResult<ApiPaginatedResponse<AiRole>> => {
  const api = useAccessControlApi();

  return useQuery({
    queryKey: queryKeys.roles.list(query),
    queryFn: async () => api.listRoles(query),
    // Keeps the previous page on screen while the next one loads, so paging does
    // not blank the table and jump the scroll position.
    placeholderData: (previous) => previous
  });
};

/**
 * One role, by id.
 *
 * This is what makes a stale selection recoverable: if the selected role has
 * been removed from under the reader — or was never theirs — this query is the
 * 404, and the workspace clears the selection rather than leaving a detail
 * panel open over a role that is not there.
 */
export const useRole = (roleId: string): UseQueryResult<AiRole> => {
  const api = useAccessControlApi();

  return useQuery({
    queryKey: queryKeys.roles.detail(roleId),
    queryFn: async () => api.getRole(roleId),
    enabled: roleId !== ""
  });
};

/**
 * The permission vocabulary, from the backend that enforces it.
 *
 * Deliberately not a frontend constant: a local copy could offer a permission
 * `requirePermission` never checks, or omit one the backend has added. It is a
 * closed list that changes only with a deployment, so it is cached for the
 * session rather than refetched per role.
 */
export const useAvailablePermissions = (): UseQueryResult<string[]> => {
  const api = useAccessControlApi();

  return useQuery({
    queryKey: queryKeys.permissions.available(),
    queryFn: async () => api.listAvailablePermissions(),
    staleTime: Number.POSITIVE_INFINITY
  });
};

/**
 * One role's permission set. `permissions: []` with null timestamps is the
 * ordinary "never configured" state of a new role, not an error.
 */
export const useRolePermissions = (roleId: string): UseQueryResult<RolePermissions> => {
  const api = useAccessControlApi();

  return useQuery({
    queryKey: queryKeys.permissions.forRole(roleId),
    queryFn: async () => api.getRolePermissions(roleId),
    enabled: roleId !== ""
  });
};

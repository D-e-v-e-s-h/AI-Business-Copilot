/**
 * Mirrors the Access Control API DTOs from `/api/access-control`.
 *
 * Two things are deliberately absent.
 *
 * The **six predefined roles** are not modelled: they are immutable backend
 * code constants with no document, no `aiRoleId` and no timestamps, and
 * `GET /roles` excludes them for exactly that reason. A frontend copy of their
 * names would be a second source of truth for a rule only the backend can
 * enforce — it answers 409 when one is claimed, and that message is what the UI
 * shows.
 *
 * The **permission vocabulary** is not modelled either. It has a live endpoint
 * (`GET /api/access-control/permissions`), so a union type here would be a
 * second copy of the list `requirePermission` actually enforces, free to drift
 * from it. Permissions are `string[]` and the UI renders whatever the API
 * returns.
 */

/** Mirrors `AiRoleResponse`. `companyId` is not exposed: it is always the caller's own. */
export interface AiRole {
  aiRoleId: string;
  /** The human-facing label. */
  roleName: string;
  /**
   * The load-bearing field: the backend matches a caller's main-application JWT
   * `role` claim against this, for the company's active role only.
   */
  mappedMainRole: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

/**
 * Mirrors `RolePermissionsResponse`, returned by both the read and the update
 * route.
 *
 * `createdAt`/`updatedAt` are `null` until the role has been given a permission
 * document at least once. That is the ordinary "never configured" state of a
 * newly created role, not an error, and it reads back as `permissions: []`.
 */
export interface RolePermissions {
  roleId: string;
  permissions: string[];
  createdAt: string | null;
  updatedAt: string | null;
}

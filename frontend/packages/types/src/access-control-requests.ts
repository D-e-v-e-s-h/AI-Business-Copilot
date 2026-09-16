/**
 * Request shapes for the Access Control APIs, mirroring the backend's Zod DTOs
 * exactly. Those DTOs are `.strict()`, so an extra field is a 400 rather than a
 * field quietly ignored.
 *
 * There is **no delete request** because there is no delete route and no
 * `role:delete` permission: deactivation is the off switch.
 */

/** `GET /api/access-control/roles`. */
export interface ListAiRolesQuery {
  /**
   * Serialised as `?isActive=true` / `?isActive=false`. The backend takes those
   * two literal strings rather than coercing, so that `false` cannot be read as
   * `true`; the shared client stringifies the boolean on the way out.
   */
  isActive?: boolean;
  page?: number;
  /** 1-100, defaults to 20 at the backend. */
  limit?: number;
}

/** `POST /api/access-control/roles`. Both fields are required, each at most 100 characters. */
export interface CreateAiRoleRequest {
  roleName: string;
  mappedMainRole: string;
}

/**
 * `PATCH /api/access-control/roles/:roleId`.
 *
 * Both optional, but **at least one must be present** — a PATCH that changes
 * nothing is reported as a validation error rather than accepted as a no-op.
 * `isActive` is absent on purpose: activation and deactivation have their own
 * routes and their own permissions, and this body must not become a second way
 * to reach them.
 */
export interface UpdateAiRoleRequest {
  roleName?: string;
  mappedMainRole?: string;
}

/**
 * `PATCH /api/access-control/roles/:roleId/permissions`.
 *
 * **The complete new permission set, not a delta.** The backend stores exactly
 * what it is sent, so an omitted permission is a revoked one and `[]` revokes
 * everything — which is a real administrative action, distinguishable from
 * "no document".
 */
export interface UpdateRolePermissionsRequest {
  permissions: string[];
}

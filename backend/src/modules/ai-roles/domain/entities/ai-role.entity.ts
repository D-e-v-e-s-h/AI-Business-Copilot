import {
  DEFAULT_ROLE_NAMES,
  isDefaultRoleName
} from "../../../ai-permissions/domain/constants/default-permission-matrix.js";

/**
 * Architecture_Design.excalidraw "ACCESS_CONTROL COLLECTION → AI_ROLES". The
 * field set below is the Excalidraw's exactly (`aiRoleId, companyId, roleName,
 * mappedMainRole, isActive, createdAt, updatedAt`), the standing
 * Excalidraw-priority rule established in Milestone 8.
 *
 * `mappedMainRole` is the load-bearing field: Milestone 7's enforcement path
 * (`FirestorePermissionRepository.getPermissionsForRole`) resolves a caller's
 * *main application* role — the `role` claim of the verified JWT — by querying
 * `ai_roles` for `companyId` + `mappedMainRole` + `isActive`. `roleName` is the
 * human-facing label; `mappedMainRole` is what the runtime actually matches.
 */
export interface AiRole {
  aiRoleId: string;
  companyId: string;
  roleName: string;
  mappedMainRole: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

/**
 * The six predefined roles are reserved and cannot be created, renamed or
 * remapped through this module (Milestone 22 decision 5: "Keep the six
 * predefined/default roles immutable... Continue using the existing code
 * fallback; do not auto-seed default roles into Firestore").
 *
 * The reservation is what makes that decision enforceable rather than merely
 * stated. Milestone 7's repository falls back to the frozen permission matrix
 * compiled into `default-permission-matrix.ts` only when *no* document matches,
 * so a company document carrying `mappedMainRole: "Admin"` would silently
 * replace the frozen matrix for every Admin of that company — editing a default
 * role by another name. `roleName` is reserved for the same reason one step
 * removed: a second, differently-permissioned role presented in a UI list under
 * a predefined role's name is indistinguishable from the predefined one.
 *
 * The check is exact and case-sensitive on purpose. Milestone 7 matches the JWT
 * `role` claim exactly, so a main application role of `"admin"` is a genuinely
 * different role from `"Admin"` and shadows nothing — treating it as reserved
 * would block a legitimate custom mapping.
 */
export const RESERVED_ROLE_NAMES = DEFAULT_ROLE_NAMES;

export const isReservedRoleName = (value: string): boolean => isDefaultRoleName(value.trim());

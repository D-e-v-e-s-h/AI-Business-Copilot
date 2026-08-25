import type { AiPermission } from "../entities/ai-permission.entity.js";

/**
 * The write/read side of the `ai_permissions` collection for the Access Control
 * APIs. Milestone 7's `PermissionRepository` (the enforcement path) reads the
 * same collection but is a separate, deliberately minimal interface: it answers
 * one question — what may this main-application role do — and must not grow
 * management concerns.
 *
 * Every method is scoped by `companyId`, which always comes from the verified
 * JWT.
 */
export interface AiPermissionRepository {
  /** Null when the role has no permission document yet (decision 8: at most one). */
  findByRole(companyId: string, roleId: string): Promise<AiPermission | null>;

  /** Upsert of that single per-role document. */
  save(permission: AiPermission): Promise<void>;
}

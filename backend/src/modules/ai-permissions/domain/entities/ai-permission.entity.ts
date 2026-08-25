/**
 * Architecture_Design.excalidraw "ACCESS_CONTROL COLLECTION → AI_PERMISSIONS".
 * The field set is the Excalidraw's exactly (`permissionId, roleId, companyId,
 * permissions, isActive, createdAt, updatedAt`).
 *
 * Milestone 22 decision 8: **one document per role**, which is the shape the
 * example document already implies (a single `permissions` array addressed by
 * `roleId`) and the shape Milestone 7 reads — it takes the first document
 * matching `companyId` + `roleId` + `isActive` and uses its `permissions` array
 * as the role's complete permission set. A second document for the same role
 * would be silently ignored, so `PATCH /roles/:roleId/permissions` upserts this
 * one document rather than appending.
 */
export interface AiPermission {
  permissionId: string;
  roleId: string;
  companyId: string;
  /**
   * The role's complete permission set — every value drawn from
   * `AVAILABLE_PERMISSIONS`. An empty array is meaningful and allowed: it
   * revokes everything, and because Milestone 7 falls back to the frozen matrix
   * only when *no* document matches (never when a document holds an empty
   * array), a custom role revoked this way genuinely grants nothing.
   */
  permissions: string[];
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

import type { AiRole } from "../domain/entities/ai-role.entity.js";

/**
 * `companyId` is omitted: every role a caller can reach belongs to their own
 * company, so the field could only echo their own token back at them (the
 * Milestone 19/21 response-DTO reasoning). Chapter 9 keeps database models and
 * API DTOs separate, so the Firestore document is never returned directly.
 */
export interface AiRoleResponse {
  aiRoleId: string;
  roleName: string;
  mappedMainRole: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export const toAiRoleResponse = (role: AiRole): AiRoleResponse => ({
  aiRoleId: role.aiRoleId,
  roleName: role.roleName,
  mappedMainRole: role.mappedMainRole,
  isActive: role.isActive,
  createdAt: role.createdAt,
  updatedAt: role.updatedAt
});

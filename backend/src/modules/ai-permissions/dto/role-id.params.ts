import { z } from "zod";

/**
 * The two per-role permission rows address the role by the same `:roleId`
 * segment the AI Roles rows use. Kept module-local rather than imported from
 * ai-roles, per frozen rule 5 ("Keep DTOs module-specific").
 */
export const roleIdParamsSchema = z
  .object({
    roleId: z.string().trim().min(1, "roleId is required")
  })
  .strict();

export type RoleIdParams = z.infer<typeof roleIdParamsSchema>;

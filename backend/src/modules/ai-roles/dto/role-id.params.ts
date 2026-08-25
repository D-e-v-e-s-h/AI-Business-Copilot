import { z } from "zod";

export const roleIdParamsSchema = z
  .object({
    roleId: z.string().trim().min(1, "roleId is required")
  })
  .strict();

export type RoleIdParams = z.infer<typeof roleIdParamsSchema>;

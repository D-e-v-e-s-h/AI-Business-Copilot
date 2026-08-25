import { z } from "zod";

/**
 * Both fields are optional but at least one must be present, following
 * `updateIntegrationRequestSchema`: a PATCH that changes nothing is a mistake
 * worth reporting rather than a successful no-op that still moves `updatedAt`.
 *
 * `isActive` is absent on purpose — the frozen API table gives activation and
 * deactivation their own rows and their own permissions, so this body must not
 * be a second way to reach them.
 */
export const updateAiRoleRequestSchema = z
  .object({
    roleName: z.string().trim().min(1, "roleName is required").max(100, "roleName must be at most 100 characters").optional(),
    mappedMainRole: z
      .string()
      .trim()
      .min(1, "mappedMainRole is required")
      .max(100, "mappedMainRole must be at most 100 characters")
      .optional()
  })
  .strict()
  .superRefine((data, ctx) => {
    if (Object.keys(data).length === 0) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: [], message: "At least one field must be provided." });
    }
  });

export type UpdateAiRoleRequest = z.infer<typeof updateAiRoleRequestSchema>;

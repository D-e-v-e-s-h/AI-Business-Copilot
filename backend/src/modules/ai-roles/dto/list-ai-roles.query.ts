import { z } from "zod";

/**
 * `GET /api/access-control/roles` query contract. The Excalidraw defines no
 * query parameters for this row, so Chapter 9 governs: the standard
 * `?page=&limit=` pagination plus whatever the module defines through Zod
 * ("each module will define its own allowed query parameters").
 *
 * `isActive` is an explicit `"true" | "false"` enum rather than
 * `z.coerce.boolean()`, which would read `?isActive=false` as `true` — the
 * Milestone 21 reasoning, and it matters more here, where the filter decides
 * whether a caller is looking at the roles that currently grant anything.
 *
 * `.strict()` means `?companyId=...` is a 400 rather than a silently ignored
 * attempt to widen the listing beyond the caller's own tenant.
 */
export const listAiRolesQuerySchema = z
  .object({
    isActive: z
      .enum(["true", "false"], { errorMap: () => ({ message: "isActive must be true or false" }) })
      .transform((value) => value === "true")
      .optional(),
    page: z.coerce.number().int().min(1, "page must be at least 1").default(1),
    limit: z.coerce.number().int().min(1, "limit must be at least 1").max(100, "limit must be at most 100").default(20)
  })
  .strict();

export type ListAiRolesQuery = z.infer<typeof listAiRolesQuerySchema>;

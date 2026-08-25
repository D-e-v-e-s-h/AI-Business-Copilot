import { z } from "zod";

import { AVAILABLE_PERMISSIONS } from "../domain/constants/available-permissions.js";

/**
 * The role's complete new permission set.
 *
 * Every entry is validated against the frozen vocabulary (decision 2), so a
 * typo — or one of the illustrative `"ai:chat"`-style strings from the
 * Excalidraw's example document — is a 400 naming the field rather than a role
 * saved with a permission no `requirePermission(...)` call will ever ask for.
 *
 * An empty array is allowed on purpose: revoking every permission is a real
 * administrative action, and it is distinguishable from "no document" because
 * Milestone 7 falls back to the default matrix only when no document matches.
 */
export const updateRolePermissionsRequestSchema = z
  .object({
    permissions: z
      .array(
        z.enum(AVAILABLE_PERMISSIONS, {
          errorMap: () => ({ message: "Unknown permission" })
        })
      )
      .max(AVAILABLE_PERMISSIONS.length, "permissions contains more entries than there are available permissions")
  })
  .strict();

export type UpdateRolePermissionsRequest = z.infer<typeof updateRolePermissionsRequestSchema>;

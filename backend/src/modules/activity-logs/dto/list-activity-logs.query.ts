import { z } from "zod";

import { ACTIVITY_ACTIONS, ACTIVITY_RESOURCES } from "../domain/entities/activity-log.entity.js";

/**
 * The frozen query contract, Architecture_Design.excalidraw:
 *
 *   ?userId=usr_001 · ?action=UPDATE · ?resource=INTEGRATION
 *   ?from=2026-08-01&to=2026-08-10 · ?page=1&limit=20
 *   "These can also be combined."
 *
 * `.strict()` (Chapter 9) means an unknown query parameter is a 400 rather than
 * being silently ignored — including `companyId`, which must come from the
 * token and can therefore never be supplied by a client (decision D6).
 *
 * `action` and `resource` are validated against the controlled vocabularies
 * (decision D2), so a typo returns a field error naming the valid values
 * instead of an empty page that looks like "nothing happened".
 */
export const listActivityLogsQuerySchema = z
  .object({
    userId: z.string().trim().min(1, "userId must not be empty").optional(),
    action: z.enum(ACTIVITY_ACTIONS).optional(),
    resource: z.enum(ACTIVITY_RESOURCES).optional(),
    from: z.string().date("from must be a valid date (YYYY-MM-DD)").optional(),
    to: z.string().date("to must be a valid date (YYYY-MM-DD)").optional(),
    page: z.coerce.number().int().min(1, "page must be at least 1").default(1),
    limit: z.coerce.number().int().min(1, "limit must be at least 1").max(100, "limit must be at most 100").default(20)
  })
  .strict();

export type ListActivityLogsQuery = z.infer<typeof listActivityLogsQuerySchema>;

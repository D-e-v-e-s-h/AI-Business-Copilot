import { z } from "zod";

import { INTEGRATION_STATUSES } from "../domain/entities/integration.entity.js";

export const listIntegrationsQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1, "page must be at least 1").default(1),
    limit: z.coerce.number().int().min(1, "limit must be at least 1").max(100, "limit must be at most 100").default(20),
    status: z.enum(INTEGRATION_STATUSES).optional()
  })
  .strict();

export type ListIntegrationsQuery = z.infer<typeof listIntegrationsQuerySchema>;

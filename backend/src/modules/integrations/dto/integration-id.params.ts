import { z } from "zod";

export const integrationIdParamsSchema = z
  .object({
    integrationId: z.string().trim().min(1, "integrationId is required")
  })
  .strict();

export type IntegrationIdParams = z.infer<typeof integrationIdParamsSchema>;

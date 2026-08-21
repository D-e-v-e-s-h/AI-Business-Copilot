import { z } from "zod";

export const applicationIdParamsSchema = z
  .object({
    applicationId: z.string().trim().min(1, "applicationId is required")
  })
  .strict();

export type ApplicationIdParams = z.infer<typeof applicationIdParamsSchema>;

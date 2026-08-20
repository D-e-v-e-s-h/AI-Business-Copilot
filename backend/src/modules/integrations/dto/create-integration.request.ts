import { z } from "zod";

import { APPLICATION_TYPES, AUTHENTICATION_TYPES } from "../domain/entities/integration.entity.js";
import { validateCredentialsShape } from "./credentials.schema.js";

export const createIntegrationRequestSchema = z
  .object({
    applicationName: z.string().trim().min(1, "applicationName is required").max(200),
    applicationType: z.enum(APPLICATION_TYPES),
    baseApiUrl: z.string().trim().url("baseApiUrl must be a valid URL"),
    swaggerUrl: z.string().trim().url("swaggerUrl must be a valid URL"),
    authenticationType: z.enum(AUTHENTICATION_TYPES),
    credentials: z.record(z.string(), z.string()).optional(),
    injectSettings: z.boolean(),
    settingsPath: z.string().trim().min(1, "settingsPath is required").max(500).optional()
  })
  .strict()
  .superRefine((data, ctx) => {
    const credentialsResult = validateCredentialsShape(data.authenticationType, data.credentials);

    if (!credentialsResult.success) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["credentials"], message: credentialsResult.message });
    }

    if (data.injectSettings && !data.settingsPath) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["settingsPath"],
        message: "settingsPath is required when injectSettings is true"
      });
    }
  });

export type CreateIntegrationRequest = z.infer<typeof createIntegrationRequestSchema>;

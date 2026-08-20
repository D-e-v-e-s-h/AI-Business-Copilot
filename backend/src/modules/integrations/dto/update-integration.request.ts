import { z } from "zod";

import { APPLICATION_TYPES, AUTHENTICATION_TYPES } from "../domain/entities/integration.entity.js";
import { validateCredentialsShape } from "./credentials.schema.js";

export const updateIntegrationRequestSchema = z
  .object({
    applicationName: z.string().trim().min(1, "applicationName is required").max(200).optional(),
    applicationType: z.enum(APPLICATION_TYPES).optional(),
    baseApiUrl: z.string().trim().url("baseApiUrl must be a valid URL").optional(),
    swaggerUrl: z.string().trim().url("swaggerUrl must be a valid URL").optional(),
    authenticationType: z.enum(AUTHENTICATION_TYPES).optional(),
    credentials: z.record(z.string(), z.string()).optional(),
    injectSettings: z.boolean().optional(),
    settingsPath: z.string().trim().min(1, "settingsPath is required").max(500).optional()
  })
  .strict()
  .superRefine((data, ctx) => {
    if (Object.keys(data).length === 0) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: [], message: "At least one field must be provided." });
      return;
    }

    if (data.credentials !== undefined && data.authenticationType === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["authenticationType"],
        message: "authenticationType is required when credentials are provided."
      });
    }

    if (data.authenticationType !== undefined) {
      const credentialsResult = validateCredentialsShape(data.authenticationType, data.credentials);

      if (!credentialsResult.success) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["credentials"], message: credentialsResult.message });
      }
    }
  });

export type UpdateIntegrationRequest = z.infer<typeof updateIntegrationRequestSchema>;

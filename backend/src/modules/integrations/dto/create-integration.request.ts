import { z } from "zod";

import { APPLICATION_TYPES, AUTHENTICATION_TYPES } from "../domain/entities/integration.entity.js";
import { findOutboundUrlError } from "../domain/services/outbound-address.service.js";
import { validateCredentialsShape } from "./credentials.schema.js";

export const createIntegrationRequestSchema = z
  .object({
    applicationName: z.string().trim().min(1, "applicationName is required").max(200),
    applicationType: z.enum(APPLICATION_TYPES),
    // Milestone 31: the cheap first pass of the outbound destination policy.
    // Passing here is not permission to connect — the guarded HTTP client
    // re-applies the address rule against the address DNS actually resolves,
    // which is what a hostname check cannot do.
    baseApiUrl: z
      .string()
      .trim()
      .url("baseApiUrl must be a valid URL")
      .superRefine((value, ctx) => {
        const error = findOutboundUrlError(value);

        if (error) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, message: error });
        }
      }),
    // Milestone 31: the cheap first pass of the outbound destination policy.
    // Passing here is not permission to connect — the guarded HTTP client
    // re-applies the address rule against the address DNS actually resolves,
    // which is what a hostname check cannot do.
    swaggerUrl: z
      .string()
      .trim()
      .url("swaggerUrl must be a valid URL")
      .superRefine((value, ctx) => {
        const error = findOutboundUrlError(value);

        if (error) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, message: error });
        }
      }),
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

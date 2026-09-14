import { z } from "zod";

import { APPLICATION_TYPES, AUTHENTICATION_TYPES } from "../domain/entities/integration.entity.js";
import { findOriginError, MAX_ALLOWED_ORIGINS, normaliseAllowedOrigins } from "../domain/services/browser-origin.service.js";
import { findOutboundUrlError } from "../domain/services/outbound-address.service.js";
import { validateCredentialsShape } from "./credentials.schema.js";

/**
 * Optional on create and defaulted to an empty array by the use case: the
 * architecture says an empty array permits no browser origin, so an owner who
 * registers an application before knowing where the widget will live gets the
 * closed state rather than an open one.
 */
export const allowedOriginsSchema = z
  .array(z.string().trim().min(1, "An origin cannot be empty"))
  .max(MAX_ALLOWED_ORIGINS, `At most ${MAX_ALLOWED_ORIGINS} origins are allowed`)
  .superRefine((values, ctx) => {
    normaliseAllowedOrigins(values).forEach((origin) => {
      const error = findOriginError(origin);

      if (error) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: error });
      }
    });
  });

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
    allowedOrigins: allowedOriginsSchema.optional(),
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

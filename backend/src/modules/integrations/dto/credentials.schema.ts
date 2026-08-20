import { z } from "zod";

import type { AuthenticationType, IntegrationCredentials } from "../domain/entities/integration.entity.js";

export const bearerCredentialsSchema = z
  .object({ bearerToken: z.string().trim().min(1, "bearerToken is required") })
  .strict();

export const apiKeyCredentialsSchema = z
  .object({
    apiKey: z.string().trim().min(1, "apiKey is required"),
    headerName: z.string().trim().min(1, "headerName is required")
  })
  .strict();

export const oauth2CredentialsSchema = z
  .object({
    clientId: z.string().trim().min(1, "clientId is required"),
    clientSecret: z.string().trim().min(1, "clientSecret is required"),
    tokenUrl: z.string().trim().url("tokenUrl must be a valid URL")
  })
  .strict();

export const CREDENTIAL_SCHEMAS_BY_AUTH_TYPE: Record<Exclude<AuthenticationType, "NONE">, z.ZodTypeAny> = {
  BEARER: bearerCredentialsSchema,
  API_KEY: apiKeyCredentialsSchema,
  OAUTH2: oauth2CredentialsSchema
};

export type CredentialsShapeValidation = { success: true } | { success: false; message: string };

/**
 * Validates that `credentials` matches the shape required by `authenticationType`
 * without mutating/transforming the value (used from Zod superRefine, which only
 * collects issues rather than replacing the parsed value).
 */
export const validateCredentialsShape = (
  authenticationType: AuthenticationType,
  credentials: unknown
): CredentialsShapeValidation => {
  if (authenticationType === "NONE") {
    return credentials === undefined
      ? { success: true }
      : { success: false, message: "credentials must not be provided when authenticationType is NONE" };
  }

  const schema = CREDENTIAL_SCHEMAS_BY_AUTH_TYPE[authenticationType];
  const result = schema.safeParse(credentials);

  return result.success
    ? { success: true }
    : { success: false, message: `credentials must match the required shape for ${authenticationType}` };
};

/**
 * Converts a request's loosely-typed `credentials` record into a properly-typed
 * domain IntegrationCredentials value. Only call after validateCredentialsShape
 * has already confirmed the shape is valid (e.g. via Zod validation upstream).
 */
export const parseCredentials = (
  authenticationType: AuthenticationType,
  credentials: unknown
): IntegrationCredentials | null => {
  if (authenticationType === "NONE") {
    return null;
  }

  return CREDENTIAL_SCHEMAS_BY_AUTH_TYPE[authenticationType].parse(credentials) as IntegrationCredentials;
};

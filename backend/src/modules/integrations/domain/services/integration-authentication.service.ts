import type { AuthenticationType, IntegrationCredentials } from "../entities/integration.entity.js";

/**
 * The authentication mechanisms this backend can actually apply to an outbound
 * request to a customer's Main Application API today.
 *
 * OAUTH2 is a valid `authenticationType` in the frozen Integration field set,
 * but the architecture defines no OAuth2 token exchange anywhere (no grant
 * type, no token-request encoding, no scope handling, no token caching or
 * refresh policy), so no access token can be obtained without inventing that
 * flow. Milestone 8 already excluded it from `HttpConnectionTester` for the
 * same reason. Callers must therefore reject an OAUTH2 integration explicitly
 * rather than silently sending an unauthenticated request.
 */
export const EXECUTABLE_AUTHENTICATION_TYPES = ["NONE", "BEARER", "API_KEY"] as const;

export const isExecutableAuthenticationType = (authenticationType: AuthenticationType): boolean =>
  (EXECUTABLE_AUTHENTICATION_TYPES as readonly AuthenticationType[]).includes(authenticationType);

/**
 * Builds the authentication headers for an outbound call to the customer's
 * application. Shared by the Milestone 8 connection tester and Milestone 14
 * tool execution so both apply credentials identically — the single place that
 * knows how each `authenticationType` maps onto request headers.
 *
 * Returns no headers for NONE, for missing credentials, and for OAUTH2 (see
 * `isExecutableAuthenticationType` — callers that must not proceed
 * unauthenticated check that first).
 */
export const buildAuthenticationHeaders = (
  authenticationType: AuthenticationType,
  credentials: IntegrationCredentials | null
): Record<string, string> => {
  if (!credentials) {
    return {};
  }

  if (authenticationType === "BEARER" && "bearerToken" in credentials) {
    return { Authorization: `Bearer ${credentials.bearerToken}` };
  }

  if (authenticationType === "API_KEY" && "apiKey" in credentials) {
    return { [credentials.headerName]: credentials.apiKey };
  }

  return {};
};

/**
 * "Application" is the dashboard's name for what the backend calls an
 * Integration: one customer application registered with the Copilot. The shape
 * below mirrors `IntegrationResponse` from `/api/integrations` exactly.
 *
 * Credentials are never exposed by the API - only `hasCredentials`.
 */

export const APPLICATION_TYPES = ["INVENTORY", "CRM", "HOSPITAL", "SCHOOL", "ECOMMERCE", "OTHER"] as const;
export type ApplicationType = (typeof APPLICATION_TYPES)[number];

export const AUTHENTICATION_TYPES = ["NONE", "BEARER", "API_KEY", "OAUTH2"] as const;
export type AuthenticationType = (typeof AUTHENTICATION_TYPES)[number];

export const INTEGRATION_STATUSES = ["PENDING", "ACTIVE", "INACTIVE", "FAILED"] as const;
export type IntegrationStatus = (typeof INTEGRATION_STATUSES)[number];

export interface Application {
  integrationId: string;
  companyId: string;
  applicationName: string;
  applicationType: ApplicationType;
  baseApiUrl: string;
  swaggerUrl: string;
  /**
   * Browser origins permitted to call this application's chat API. An empty
   * array means no browser origin is permitted, so an application registered
   * without one has a widget that cannot reach the API until an origin is added.
   */
  allowedOrigins: string[];
  authenticationType: AuthenticationType;
  hasCredentials: boolean;
  injectSettings: boolean;
  settingsPath: string | null;
  status: IntegrationStatus;
  lastSyncedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export const APPLICATION_TYPES = ["INVENTORY", "CRM", "HOSPITAL", "SCHOOL", "ECOMMERCE", "OTHER"] as const;

export type ApplicationType = (typeof APPLICATION_TYPES)[number];

export const AUTHENTICATION_TYPES = ["NONE", "BEARER", "API_KEY", "OAUTH2"] as const;

export type AuthenticationType = (typeof AUTHENTICATION_TYPES)[number];

export const INTEGRATION_STATUSES = ["PENDING", "ACTIVE", "INACTIVE", "FAILED"] as const;

export type IntegrationStatus = (typeof INTEGRATION_STATUSES)[number];

export type BearerCredentials = { bearerToken: string };

export type ApiKeyCredentials = { apiKey: string; headerName: string };

export type OAuth2Credentials = { clientId: string; clientSecret: string; tokenUrl: string };

export type IntegrationCredentials = BearerCredentials | ApiKeyCredentials | OAuth2Credentials;

/**
 * Integration entity (Architecture_Design.excalidraw "integrations" collection).
 * credentials is always plaintext in memory — encryption/decryption is an
 * infrastructure (Firestore repository) storage concern, not a domain concern.
 */
export interface Integration {
  integrationId: string;
  companyId: string;
  applicationName: string;
  applicationType: ApplicationType;
  baseApiUrl: string;
  swaggerUrl: string;
  authenticationType: AuthenticationType;
  credentials: IntegrationCredentials | null;
  injectSettings: boolean;
  settingsPath: string | null;
  swaggerHash: string | null;
  status: IntegrationStatus;
  lastSyncedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

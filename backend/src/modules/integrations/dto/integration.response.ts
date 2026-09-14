import type {
  ApplicationType,
  AuthenticationType,
  Integration,
  IntegrationStatus
} from "../domain/entities/integration.entity.js";

/**
 * API response shape for an Integration. Deliberately excludes internal-only
 * fields (swaggerHash, raw credentials) that must never leave the backend —
 * see PROJECT_CONTEXT.md Chapter 9, "DTO & Database Separation".
 */
export interface IntegrationResponse {
  integrationId: string;
  companyId: string;
  applicationName: string;
  applicationType: ApplicationType;
  baseApiUrl: string;
  swaggerUrl: string;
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

export const toIntegrationResponse = (integration: Integration): IntegrationResponse => ({
  integrationId: integration.integrationId,
  companyId: integration.companyId,
  applicationName: integration.applicationName,
  applicationType: integration.applicationType,
  baseApiUrl: integration.baseApiUrl,
  swaggerUrl: integration.swaggerUrl,
  allowedOrigins: integration.allowedOrigins,
  authenticationType: integration.authenticationType,
  hasCredentials: integration.credentials !== null,
  injectSettings: integration.injectSettings,
  settingsPath: integration.settingsPath,
  status: integration.status,
  lastSyncedAt: integration.lastSyncedAt,
  createdAt: integration.createdAt,
  updatedAt: integration.updatedAt
});

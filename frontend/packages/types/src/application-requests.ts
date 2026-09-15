import type { Application, ApplicationType, AuthenticationType, IntegrationStatus } from "./application";

/**
 * Request and result shapes for the Integration APIs (`/api/integrations`),
 * mirroring the backend's request DTOs exactly. The backend validates every one
 * of these with Zod in `.strict()` mode, so an extra field is a 400 rather than
 * a field quietly ignored — which is why these are modelled rather than left as
 * loose records.
 */

export interface BearerCredentials {
  bearerToken: string;
}

export interface ApiKeyCredentials {
  apiKey: string;
  headerName: string;
}

export interface OAuth2Credentials {
  clientId: string;
  clientSecret: string;
  tokenUrl: string;
}

/**
 * Credentials are write-only: they are sent on create/update and never returned.
 * A response carries `hasCredentials` and nothing more.
 */
export type ApplicationCredentials = BearerCredentials | ApiKeyCredentials | OAuth2Credentials;

export interface ListApplicationsQuery {
  page?: number;
  limit?: number;
  status?: IntegrationStatus;
}

export interface CreateApplicationRequest {
  applicationName: string;
  applicationType: ApplicationType;
  baseApiUrl: string;
  swaggerUrl: string;
  /** Omitted means `[]` — no browser origin is permitted. */
  allowedOrigins?: string[];
  authenticationType: AuthenticationType;
  /** Must be absent when `authenticationType` is NONE. */
  credentials?: ApplicationCredentials;
  injectSettings: boolean;
  /** Required by the backend whenever `injectSettings` is true. */
  settingsPath?: string;
}

/**
 * Every field optional, but at least one must be present. `credentials` may only
 * be sent alongside `authenticationType`, and `allowedOrigins` **replaces** the
 * stored list rather than merging into it.
 */
export interface UpdateApplicationRequest {
  applicationName?: string;
  applicationType?: ApplicationType;
  baseApiUrl?: string;
  swaggerUrl?: string;
  allowedOrigins?: string[];
  authenticationType?: AuthenticationType;
  credentials?: ApplicationCredentials;
  injectSettings?: boolean;
  settingsPath?: string;
}

export interface ApplicationStatusResult {
  integrationId: string;
  status: IntegrationStatus;
  lastSyncedAt: string | null;
}

export interface TestConnectionResult {
  success: boolean;
  statusCode?: number;
  message: string;
}

export interface GeneratedToolSummary {
  toolId: string;
  toolName: string;
  description: string;
  endpoint: string;
  method: string;
  keywords: string[];
  applicationId: string;
}

export interface GenerateToolsResult {
  integration: Application;
  toolsGenerated: number;
  tools: GeneratedToolSummary[];
}

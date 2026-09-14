export const APPLICATION_TYPES = ["INVENTORY", "CRM", "HOSPITAL", "SCHOOL", "ECOMMERCE", "OTHER"] as const;

export type ApplicationType = (typeof APPLICATION_TYPES)[number];

export const AUTHENTICATION_TYPES = ["NONE", "BEARER", "API_KEY", "OAUTH2"] as const;

export type AuthenticationType = (typeof AUTHENTICATION_TYPES)[number];

export const INTEGRATION_STATUSES = ["PENDING", "ACTIVE", "INACTIVE", "FAILED"] as const;

export type IntegrationStatus = (typeof INTEGRATION_STATUSES)[number];

/**
 * Which integrations the Milestone 18 Swagger sync scheduler is allowed to scan
 * — Architecture_Design.excalidraw, "Get All Syncable Integrations (ACTIVE +
 * FAILED)":
 *
 *   "ACTIVE integrations are synchronized normally. FAILED integrations are
 *    retried on subsequent sync cycles. INACTIVE and PENDING integrations are
 *    excluded. A successful sync restores FAILED → ACTIVE."
 *
 * FAILED is included precisely so a transient Swagger/network outage heals
 * itself on the next cycle instead of removing the integration from sync
 * permanently. PENDING has never had tools generated (the owner has not run
 * Generate Tools yet) and INACTIVE was switched off deliberately — syncing
 * either would act against the owner's intent.
 */
export const SYNCABLE_INTEGRATION_STATUSES = ["ACTIVE", "FAILED"] as const;

export type SyncableIntegrationStatus = (typeof SYNCABLE_INTEGRATION_STATUSES)[number];

export const isSyncableIntegrationStatus = (status: IntegrationStatus): status is SyncableIntegrationStatus =>
  (SYNCABLE_INTEGRATION_STATUSES as readonly IntegrationStatus[]).includes(status);

/**
 * Which integrations tool execution may call outbound (Milestone 14's
 * "Verify Integration ACTIVE" step).
 *
 * The rule separates *owner intent* from *synchronization health*:
 *
 *  - `PENDING` and `INACTIVE` block execution. PENDING has never had tools
 *    generated, and INACTIVE was switched off deliberately — an owner who
 *    deactivated an integration expects the Copilot to stop calling that
 *    application, so both are refused before any outbound request is made.
 *  - `ACTIVE` and `FAILED` permit execution. FAILED records only that the last
 *    *Swagger synchronization* failed; it says nothing about whether the
 *    customer's business API is reachable, and the tools already in Redis are
 *    still the last known-good set. Blocking on FAILED would turn a Swagger-host
 *    hiccup into a total Copilot outage for that application until the next sync
 *    cycle — a strictly larger failure than the one being reported. The status
 *    stays visible through `GET /api/integrations/:integrationId/status` while
 *    the scheduler retries.
 *
 * This set coincides with SYNCABLE_INTEGRATION_STATUSES today, but the two
 * answer different questions and are deliberately kept independent: one decides
 * what the scheduler scans, the other what may be called outbound.
 */
export const EXECUTABLE_INTEGRATION_STATUSES = ["ACTIVE", "FAILED"] as const;

export type ExecutableIntegrationStatus = (typeof EXECUTABLE_INTEGRATION_STATUSES)[number];

export const isExecutableIntegrationStatus = (status: IntegrationStatus): status is ExecutableIntegrationStatus =>
  (EXECUTABLE_INTEGRATION_STATUSES as readonly IntegrationStatus[]).includes(status);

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
  /**
   * Browser origins permitted to call this application's chat API
   * (Architecture_Design.excalidraw, Collection 1). An empty array means no
   * browser origin is permitted — which is the value every integration created
   * before Milestone 42 reads back as, so an existing customer's widget stays
   * blocked until an origin is registered deliberately.
   */
  allowedOrigins: string[];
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

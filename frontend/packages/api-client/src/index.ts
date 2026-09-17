/**
 * Shared API client foundation.
 *
 * ARCHITECTURAL RULE (Architecture_Design.excalidraw): apps may depend on
 * packages; packages must never depend on apps. Nothing here imports from
 * apps/, and nothing here knows which app is calling it.
 */

export { createApiClient, DEFAULT_TIMEOUT_MS } from "./api-client";
export { createAccessControlApi } from "./feature/access-control";
export type { AccessControlApi } from "./feature/access-control";
export { createActivityLogsApi } from "./feature/activity-logs";
export type { ActivityLogsApi } from "./feature/activity-logs";
export { createAnalyticsApi } from "./feature/analytics";
export type { AnalyticsApi } from "./feature/analytics";
export { createChatApi, CHAT_SEND_TIMEOUT_MS } from "./feature/chat";
export type { ChatApi } from "./feature/chat";
export { createIntegrationsApi } from "./feature/integrations";
export type { IntegrationsApi } from "./feature/integrations";
export { createNotificationsApi } from "./feature/notifications";
export type { NotificationsApi } from "./feature/notifications";
export { createReportsApi } from "./feature/reports";
export type { ReportsApi } from "./feature/reports";
export { createReportSettingsApi } from "./feature/report-settings";
export type { ReportSettingsApi } from "./feature/report-settings";
export type { ApiClient, ApiClientConfig, QueryValue, RequestOptions } from "./api-client";
export { ApiError, CLIENT_ERROR_CODES, toApiError, toFieldErrors } from "./errors";
export { createRequestId, isValidRequestId } from "./request-id";
export { resolveToken, unconfiguredTokenProvider } from "./token-provider";
export type { TokenProvider } from "./token-provider";

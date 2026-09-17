/**
 * Shared API-facing types.
 *
 * ARCHITECTURAL RULE (Architecture_Design.excalidraw): these represent API DTOs
 * only, never backend Firestore models. Nothing here is derived from a
 * persistence shape, and nothing here may depend on an app.
 */

export * from "./api";
export * from "./access-control";
export * from "./access-control-requests";
export * from "./activity-log";
export * from "./activity-log-requests";
export * from "./application";
export * from "./application-requests";
export * from "./chat";
export * from "./chat-requests";
export * from "./analytics";
export * from "./analytics-requests";
export * from "./report";
export * from "./report-settings";
export * from "./report-requests";
export * from "./notification";
export * from "./notification-requests";

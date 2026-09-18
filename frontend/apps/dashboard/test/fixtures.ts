import type { ChatMessage, Conversation, Report, ReportSettings } from "@copilot/types";
import type { Application } from "@copilot/types";

/**
 * Shared fixtures for shapes several suites need.
 *
 * Built in full and typed rather than cast from a partial: a cast would let a
 * field added to `@copilot/types` go missing here silently, and the compile
 * error is the whole point of having the type.
 */
export const anApplication = (overrides: Partial<Application> = {}): Application => ({
  integrationId: "app_1",
  companyId: "co_1",
  applicationName: "Shop",
  applicationType: "ECOMMERCE",
  baseApiUrl: "https://api.example",
  swaggerUrl: "https://api.example/openapi.json",
  allowedOrigins: ["https://shop.example"],
  authenticationType: "BEARER",
  hasCredentials: true,
  injectSettings: false,
  settingsPath: null,
  status: "ACTIVE",
  lastSyncedAt: "2026-02-01T00:00:00.000Z",
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-02-01T00:00:00.000Z",
  ...overrides
});

export const aReport = (overrides: Partial<Report> = {}): Report => ({
  reportId: "rep_1",
  companyId: "co_1",
  applicationId: "app_1",
  reportSettingId: "rs_1",
  reportDate: "2026-02-01",
  fileName: "shop-2026-02-01.pdf",
  contentType: "application/pdf",
  fileSize: 2048,
  createdAt: "2026-02-01T08:00:00.000Z",
  expiresAt: "2026-05-02T08:00:00.000Z",
  ...overrides
});

/**
 * A fully mapped, enabled settings document — the shape the edit form renders
 * from. `deliveryDestination` is present because the optional field is exactly
 * the one an edit has to carry through untouched.
 */
export const aReportSettings = (overrides: Partial<ReportSettings> = {}): ReportSettings => ({
  reportSettingId: "rs_1",
  companyId: "co_1",
  applicationId: "app_1",
  isEnabled: true,
  reportTime: "08:00",
  timezone: "Asia/Kolkata",
  reportFrequency: "DAILY",
  deliveryChannel: "WHATSAPP",
  deliveryDestination: "+919876543210",
  selectedSections: ["salesTrend"],
  sectionToolMapping: { salesTrend: "tool_sales" },
  sectionFieldMapping: { salesTrend: { labelField: "data.month", valueField: "data.total" } },
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-02-01T00:00:00.000Z",
  ...overrides
});

export const aConversation = (overrides: Partial<Conversation> = {}): Conversation => ({
  conversationId: "conv_1",
  applicationId: "app_1",
  title: "Yesterday's orders",
  status: "ACTIVE",
  lastMessageAt: "2026-02-01T09:00:00.000Z",
  createdAt: "2026-02-01T08:00:00.000Z",
  updatedAt: "2026-02-01T09:00:00.000Z",
  ...overrides
});

export const aMessage = (overrides: Partial<ChatMessage> = {}): ChatMessage => ({
  messageId: "msg_1",
  conversationId: "conv_1",
  applicationId: "app_1",
  senderType: "USER",
  content: "How many orders yesterday?",
  contentType: "TEXT",
  status: "COMPLETED",
  toolsUsed: [],
  createdAt: "2026-02-01T09:00:00.000Z",
  ...overrides
});

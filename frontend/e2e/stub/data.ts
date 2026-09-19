import type {
  ActivityLog,
  AiRole,
  Analytics,
  Application,
  Conversation,
  IntegrationStatus,
  Notification,
  Report
} from "@copilot/types";

import { DEMO_HOST_BASE_URL, E2E_APPLICATION_ID } from "./config";

/**
 * Canned data, typed against `@copilot/types` so a contract change breaks this
 * file rather than a spec's assertion.
 *
 * Everything here is **fixed** — no clock, no randomness, no counter. A browser
 * suite that has to re-read what it just wrote is testing the stub; these specs
 * test the browser.
 */

const ISO = (day: number): string => `2026-03-${String(day).padStart(2, "0")}T09:00:00.000Z`;

const STATUS_CYCLE: readonly IntegrationStatus[] = ["ACTIVE", "PENDING", "INACTIVE", "FAILED"];

/**
 * Twenty-five applications, so the listing pages at the dashboard's own
 * `DEFAULT_PAGE_SIZE` of 20 and the pager has a second page to reach. The first
 * one is the application demo-host embeds the widget for, so both halves of the
 * suite refer to the same record.
 */
export const applications: Application[] = Array.from({ length: 25 }, (_, index) => {
  const number = index + 1;
  const isWidgetApplication = index === 0;

  return {
    integrationId: isWidgetApplication ? E2E_APPLICATION_ID : `integration-${String(number).padStart(2, "0")}`,
    companyId: "company-e2e",
    applicationName: isWidgetApplication ? "Northwind Supplies" : `Application ${String(number).padStart(2, "0")}`,
    applicationType: isWidgetApplication ? "ECOMMERCE" : "OTHER",
    baseApiUrl: "https://api.example.test",
    swaggerUrl: "https://api.example.test/openapi.json",
    allowedOrigins: isWidgetApplication ? [DEMO_HOST_BASE_URL] : [],
    authenticationType: isWidgetApplication ? "BEARER" : "NONE",
    hasCredentials: isWidgetApplication,
    injectSettings: false,
    settingsPath: null,
    status: STATUS_CYCLE[index % STATUS_CYCLE.length] as IntegrationStatus,
    lastSyncedAt: isWidgetApplication ? ISO(2) : null,
    createdAt: ISO(1),
    updatedAt: ISO(2)
  };
});

export const conversations: Conversation[] = [
  {
    conversationId: "conversation-1",
    applicationId: E2E_APPLICATION_ID,
    title: "Stock levels for March",
    status: "ACTIVE",
    lastMessageAt: ISO(3),
    createdAt: ISO(3),
    updatedAt: ISO(3)
  }
];

export const notifications: Notification[] = [
  {
    notificationId: "notification-1",
    type: "SUCCESS",
    message: "Daily report generated.",
    isRead: false,
    redirectPath: "/reports",
    createdAt: ISO(4),
    updatedAt: ISO(4)
  },
  {
    notificationId: "notification-2",
    type: "SUCCESS",
    message: "Tools generated for Northwind Supplies.",
    isRead: true,
    redirectPath: null,
    createdAt: ISO(3),
    updatedAt: ISO(3)
  }
];

export const unreadNotificationCount = 1;

export const roles: AiRole[] = [
  {
    aiRoleId: "role-1",
    roleName: "Warehouse Analyst",
    mappedMainRole: "analyst",
    isActive: true,
    createdAt: ISO(1),
    updatedAt: ISO(1)
  }
];

/**
 * The permission vocabulary is served rather than mirrored into `@copilot/types`,
 * exactly as the real endpoint serves it (Milestone 48): the dashboard groups
 * these by the prefix before `:` and renders the strings themselves.
 */
export const permissions: string[] = [
  "integration:view",
  "integration:create",
  "analytics:view",
  "report-settings:view",
  "activity-log:view",
  "notification:view",
  "role:view",
  "permission:view"
];

export const activityLogs: ActivityLog[] = [
  {
    activityLogId: "activity-1",
    companyId: "company-e2e",
    userId: "user-e2e",
    action: "GENERATE",
    resource: "TOOL",
    resourceId: E2E_APPLICATION_ID,
    status: "SUCCESS",
    metadata: { toolCount: 12 },
    createdAt: ISO(4)
  },
  {
    activityLogId: "activity-2",
    companyId: "company-e2e",
    userId: "SYSTEM",
    action: "CREATE",
    resource: "REPORT",
    resourceId: "report-1",
    status: "SUCCESS",
    metadata: {},
    createdAt: ISO(3)
  }
];

export const reports: Report[] = [
  {
    reportId: "report-1",
    companyId: "company-e2e",
    applicationId: E2E_APPLICATION_ID,
    reportSettingId: "report-setting-1",
    reportDate: "2026-03-03",
    fileName: "northwind-2026-03-03.pdf",
    contentType: "application/pdf",
    fileSize: 84_211,
    createdAt: ISO(3),
    expiresAt: ISO(28)
  }
];

export const analytics: Analytics[] = [
  {
    analyticsId: "analytics-1",
    companyId: "company-e2e",
    applicationId: E2E_APPLICATION_ID,
    date: "2026-03-03",
    metrics: [
      { key: "orders", label: "Orders", value: 128 },
      { key: "sales", label: "Sales", value: 9_450 }
    ],
    aiSummary: "Orders held steady while sales rose slightly.",
    status: "COMPLETED",
    createdAt: ISO(3),
    updatedAt: ISO(3)
  }
];

/** The reply every ordinary chat turn is answered with. */
export const CHAT_REPLY = "You have 128 orders and 42 products below their reorder point.";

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

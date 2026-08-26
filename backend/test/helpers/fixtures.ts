import { randomBytes } from "node:crypto";

import { SignJWT } from "jose";

import type { Integration } from "../../src/modules/integrations/domain/entities/integration.entity.js";
import type { Tool } from "../../src/modules/ai/tools/domain/entities/tool.entity.js";
import type { ReportSettings } from "../../src/modules/report-settings/domain/entities/report-settings.entity.js";

/** Verification key for tests that inject it into `authenticateJwt`. */
export const testJwtSecret = new TextEncoder().encode("test-main-application-secret");

export const createToken = async (
  claims: Record<string, unknown> = { userId: "user-1", companyId: "company-1", role: "Admin" },
  secret: Uint8Array = testJwtSecret
): Promise<string> =>
  new SignJWT(claims).setProtectedHeader({ alg: "HS256", typ: "JWT" }).setIssuedAt().setExpirationTime("1h").sign(secret);

/**
 * A real AES-256-GCM key, so integration tests exercise the genuine credential
 * encryption round-trip rather than a stubbed cipher. Generated per process —
 * no key is committed.
 */
export const testEncryptionKey = randomBytes(32).toString("base64");

export const anIntegration = (overrides: Partial<Integration> = {}): Integration => ({
  integrationId: "app-1",
  companyId: "company-1",
  applicationName: "Inventory ERP",
  applicationType: "INVENTORY",
  baseApiUrl: "http://127.0.0.1:1/api",
  swaggerUrl: "https://inventory.example.com/swagger.json",
  authenticationType: "BEARER",
  credentials: { bearerToken: "super-secret-integration-token" },
  injectSettings: false,
  settingsPath: null,
  swaggerHash: "hash-1",
  status: "ACTIVE",
  lastSyncedAt: "2026-08-20T10:30:00.000Z",
  createdAt: "2026-08-20T10:00:00.000Z",
  updatedAt: "2026-08-20T10:30:00.000Z",
  ...overrides
});

export const aTool = (overrides: Partial<Tool> = {}): Tool => ({
  toolId: "tool-low-stock",
  toolName: "getLowStockProducts",
  description: "Returns all products below minimum stock",
  endpoint: "/products/low-stock",
  method: "GET",
  parameters: [],
  keywords: ["stock", "inventory", "low stock", "products"],
  applicationId: "app-1",
  ...overrides
});

export const reportSettings = (overrides: Partial<ReportSettings> = {}): ReportSettings => ({
  reportSettingId: "rs-1",
  companyId: "company-1",
  applicationId: "app-1",
  isEnabled: true,
  reportTime: "08:00",
  timezone: "UTC",
  reportFrequency: "DAILY",
  deliveryChannel: "WHATSAPP",
  deliveryDestination: "+919876543210",
  selectedSections: ["salesTrend", "categoryWiseSales", "topProducts", "lowStockProducts"],
  sectionToolMapping: {
    salesTrend: "tool-sales",
    categoryWiseSales: "tool-category",
    topProducts: "tool-top",
    lowStockProducts: "tool-stock"
  },
  sectionFieldMapping: {
    salesTrend: { labelField: "month", valueField: "total_sales" },
    categoryWiseSales: { labelField: "data.category", valueField: "data.amount" },
    topProducts: { nameField: "productName", valueField: "unitsSold" },
    lowStockProducts: { nameField: "sku", stockField: "quantity" }
  },
  createdAt: "2026-08-01T00:00:00.000Z",
  updatedAt: "2026-08-01T00:00:00.000Z",
  ...overrides
});

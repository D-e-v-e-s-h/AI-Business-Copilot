/**
 * The canonical, closed AI permission vocabulary — Architecture_Design.
 * excalidraw's "Final Permission List", in its own grouping and order.
 *
 * Milestone 22 decision 2: this list is authoritative. The Excalidraw's
 * AI_PERMISSIONS example document shows values in a different shape
 * (`"ai:chat"`, `"ai:analytics:view"`, `"ai:reports:view"`,
 * `"ai:settings:update"`), but none of those strings appears in the Final
 * Permission List, in any permission matrix, or in a single `requirePermission`
 * call in this codebase — they are illustrative. Validating against the strings
 * the middleware actually enforces is what stops a role being saved with
 * permissions that can never match anything.
 *
 * `default-permission-matrix.ts` is deliberately left untouched: it is
 * Milestone 7's enforcement fallback and is composed of exactly these strings,
 * a correspondence pinned by a test rather than by an import, so neither file
 * can drift without failing the suite.
 */
export const AVAILABLE_PERMISSIONS = [
  "chat:conversation:create",
  "chat:conversation:view",
  "chat:conversation:update",
  "chat:conversation:delete",
  "analytics:view",
  "report-settings:view",
  "report-settings:update",
  "integration:create",
  "integration:view",
  "integration:update",
  "integration:test-connection",
  "integration:generate-tools",
  "integration:activate",
  "integration:deactivate",
  "notification:view",
  "notification:update",
  "notification:delete",
  "activity-log:view",
  "role:create",
  "role:view",
  "role:update",
  "role:activate",
  "role:deactivate",
  "permission:view",
  "permission:update"
] as const;

export type AvailablePermission = (typeof AVAILABLE_PERMISSIONS)[number];

export const isAvailablePermission = (value: string): value is AvailablePermission =>
  (AVAILABLE_PERMISSIONS as readonly string[]).includes(value);

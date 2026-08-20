export const DEFAULT_ROLE_NAMES = [
  "Super Admin",
  "Admin",
  "Manager",
  "Employee",
  "Intern",
  "User"
] as const;

export type DefaultRoleName = (typeof DEFAULT_ROLE_NAMES)[number];

export const isDefaultRoleName = (role: string): role is DefaultRoleName =>
  (DEFAULT_ROLE_NAMES as readonly string[]).includes(role);

const CHAT_PERMISSIONS = [
  "chat:conversation:create",
  "chat:conversation:view",
  "chat:conversation:update",
  "chat:conversation:delete"
] as const;

const NOTIFICATION_PERMISSIONS = [
  "notification:view",
  "notification:update",
  "notification:delete"
] as const;

const INTEGRATION_PERMISSIONS_FULL = [
  "integration:create",
  "integration:view",
  "integration:update",
  "integration:test-connection",
  "integration:generate-tools",
  "integration:activate",
  "integration:deactivate"
] as const;

/**
 * Frozen permission matrix (PROJECT_CONTEXT.md Chapter 7 / Architecture_Design.excalidraw).
 * Used only as a fallback when no AI role/permission document exists in Firestore for a
 * default role name — custom roles must be defined in Firestore.
 */
export const DEFAULT_PERMISSION_MATRIX: Readonly<Record<DefaultRoleName, readonly string[]>> = {
  "Super Admin": [
    ...CHAT_PERMISSIONS,
    "analytics:view",
    "report-settings:view",
    "report-settings:update",
    ...INTEGRATION_PERMISSIONS_FULL,
    ...NOTIFICATION_PERMISSIONS,
    "activity-log:view",
    "role:create",
    "role:view",
    "role:update",
    "role:activate",
    "role:deactivate",
    "permission:view",
    "permission:update"
  ],
  Admin: [
    ...CHAT_PERMISSIONS,
    "analytics:view",
    "report-settings:view",
    "report-settings:update",
    ...INTEGRATION_PERMISSIONS_FULL,
    ...NOTIFICATION_PERMISSIONS,
    "activity-log:view",
    "role:view",
    "permission:view"
  ],
  Manager: [...CHAT_PERMISSIONS, "analytics:view", "integration:view", ...NOTIFICATION_PERMISSIONS],
  Employee: [...CHAT_PERMISSIONS, ...NOTIFICATION_PERMISSIONS],
  Intern: [...CHAT_PERMISSIONS, ...NOTIFICATION_PERMISSIONS],
  User: [...CHAT_PERMISSIONS, ...NOTIFICATION_PERMISSIONS]
};

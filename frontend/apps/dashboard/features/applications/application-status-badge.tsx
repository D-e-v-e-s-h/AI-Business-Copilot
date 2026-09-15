import { Badge } from "@copilot/ui";
import type { IntegrationStatus } from "@copilot/types";

/**
 * The four statuses the architecture defines, with the meaning an operator
 * needs rather than the raw word:
 *
 *   PENDING  — registered, tools not generated yet; not usable by chat
 *   ACTIVE   — synced and serving
 *   INACTIVE — switched off by its owner; deliberately blocked
 *   FAILED   — a Swagger sync failed, but the last known-good tools still
 *              execute, so chat and reports keep working
 */
const TONE: Record<IntegrationStatus, "neutral" | "success" | "danger"> = {
  PENDING: "neutral",
  ACTIVE: "success",
  INACTIVE: "neutral",
  FAILED: "danger"
};

export const STATUS_DESCRIPTION: Record<IntegrationStatus, string> = {
  PENDING: "Registered. Generate tools to activate it.",
  ACTIVE: "Synced and serving chat and reports.",
  INACTIVE: "Switched off. Tool execution is blocked.",
  FAILED: "The last Swagger sync failed. The previous tools are still in use."
};

export const ApplicationStatusBadge = ({ status }: { status: IntegrationStatus }) => (
  <Badge tone={TONE[status]}>{status}</Badge>
);

import type { Tool } from "../../../tools/domain/entities/tool.entity.js";

/**
 * PROJECT_CONTEXT.md Chapter 8 / Architecture_Design.excalidraw frozen intent
 * outcomes. MULTI_TOOL is explicitly "reserved for Version 2" by the frozen
 * design — this milestone's Intent Analysis node never produces it, and no
 * node in this graph implements a MULTI_TOOL branch.
 */
export type IntentType = "NO_TOOL" | "SINGLE_TOOL" | "MULTI_TOOL";

export type GraphError = {
  step: string;
  message: string;
};

/**
 * Temporary per-request workflow state (Chapter 8 "GraphState" / Excalidraw
 * "Graph State"), trimmed to what the workflow actually uses. conversationId
 * and conversationContext are intentionally omitted: conversation persistence
 * belongs to a future Conversation/Message module and no such entity exists
 * yet.
 */
export type GraphState = {
  userMessage: string;
  companyId: string;
  applicationId: string;
  userId: string;

  intent: IntentType | null;
  selectedTools: Tool[];

  toolParameters: Record<string, unknown>;
  missingParameters: string[];

  /**
   * The Main Application API response body from the executed tool — null when
   * no tool ran (NO_TOOL, no tool selected, missing required parameters) or
   * when the call failed (see `toolExecutionFailed`).
   */
  toolResults: unknown;
  toolExecutionFailed: boolean;

  finalResponse: string | null;

  retryCount: number;
  errors: GraphError[];
};

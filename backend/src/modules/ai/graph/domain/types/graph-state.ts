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
 * "Graph State"), trimmed to what this milestone actually uses. conversationId
 * and conversationContext are intentionally omitted: conversation persistence
 * belongs to the future Chat module and no Conversation/Message entity exists
 * yet. toolResults is intentionally omitted: this milestone selects and binds
 * a tool with extracted parameters but does not execute it against the Main
 * Application API (later-milestone work).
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

  finalResponse: string | null;

  retryCount: number;
  errors: GraphError[];
};

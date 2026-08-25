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
 * One prior message handed to the workflow as conversation context.
 *
 * Deliberately a minimal structural shape rather than the Chat module's
 * `Message` entity: Chapter 8's frozen GraphState types this field as
 * `Message[]`, but importing that entity would point `modules/ai/graph` at
 * `modules/chat` — the wrong direction (Chat is the graph's caller) and a
 * cycle. The workflow needs nothing beyond who said what, and the Chat use
 * case maps its entities onto this on the way in.
 */
export type ConversationContextMessage = {
  senderType: "USER" | "AI";
  content: string;
};

/**
 * Temporary per-request workflow state (Chapter 8 "GraphState" / Excalidraw
 * "Graph State"), trimmed to what the workflow actually uses. `conversationId`
 * and `conversationContext` are carried but never written by the graph: Chapter
 * 8's "Responsibility Separation" puts database operations and conversation
 * retrieval in the Chat service, so the Chat use case loads the history and the
 * graph only reasons over it.
 */
export type GraphState = {
  userMessage: string;
  conversationId: string;
  companyId: string;
  applicationId: string;
  userId: string;

  conversationContext: ConversationContextMessage[];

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

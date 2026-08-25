import type { ConversationContextMessage, GraphState } from "../types/graph-state.js";

export type AiWorkflowInput = {
  userMessage: string;
  conversationId: string;
  companyId: string;
  applicationId: string;
  userId: string;
  /**
   * Prior messages of this conversation, oldest first (Chapter 8 "Conversation
   * Memory"). Loaded by the Chat use case from Firestore — the permanent source
   * of truth — never by the graph itself.
   */
  conversationContext: ConversationContextMessage[];
};

/**
 * The LangGraph engine, abstracted behind a port so RunAiWorkflowUseCase never
 * imports `@langchain/langgraph` (Milestone 11 rule 7 / Chapter 10: use cases
 * must not directly depend on LangGraph). Implemented in infrastructure.
 */
export interface AiWorkflowPort {
  run(input: AiWorkflowInput): Promise<GraphState>;
}

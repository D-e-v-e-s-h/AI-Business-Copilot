import type { GraphState } from "../types/graph-state.js";

export type AiWorkflowInput = {
  userMessage: string;
  companyId: string;
  applicationId: string;
  userId: string;
};

/**
 * The LangGraph engine, abstracted behind a port so RunAiWorkflowUseCase never
 * imports `@langchain/langgraph` (Milestone 11 rule 7 / Chapter 10: use cases
 * must not directly depend on LangGraph). Implemented in infrastructure.
 */
export interface AiWorkflowPort {
  run(input: AiWorkflowInput): Promise<GraphState>;
}

import type { AiWorkflowInput } from "../../../ai/graph/domain/ports/ai-workflow.js";
import type { GraphState } from "../../../ai/graph/domain/types/graph-state.js";

/**
 * Connects Chat to the Milestone 11 LangGraph workflow. Deliberately the same
 * shape as `RunAiWorkflowUseCase.execute` so the composition root wires that
 * real use case straight through — Chat never imports `@langchain/langgraph`
 * or `openai` (Chapter 10: use cases must not depend on LLM/graph frameworks).
 */
export interface AiWorkflowRunner {
  execute(input: AiWorkflowInput): Promise<GraphState>;
}

import { AppError } from "../../../../shared/errors/app-error.js";
import { ERROR_CODES } from "../../../../shared/errors/error-codes.js";
import type { AiWorkflowInput, AiWorkflowPort } from "../domain/ports/ai-workflow.js";
import type { GraphState } from "../domain/types/graph-state.js";

/**
 * Entry point for the core LangGraph AI workflow (Chapter 8 / Architecture_
 * Design.excalidraw "LangGraph Workflow"). Depends only on the AiWorkflowPort
 * abstraction — never on `@langchain/langgraph` or `openai` directly. Has no
 * HTTP route in this milestone (chat/WebSocket API is out of scope); the
 * future Chat module will be this use case's caller, mirroring how Milestone
 * 10's Tool Registry has no route and is consumed internally.
 */
export class RunAiWorkflowUseCase {
  public constructor(private readonly workflow: AiWorkflowPort) {}

  public async execute(input: AiWorkflowInput): Promise<GraphState> {
    if (!input.userMessage.trim()) {
      throw new AppError("userMessage is required.", 400, ERROR_CODES.VALIDATION_ERROR);
    }

    try {
      return await this.workflow.run(input);
    } catch (error) {
      if (error instanceof AppError) {
        throw error;
      }

      const message = error instanceof Error ? error.message : "The AI workflow failed to produce a response.";
      throw new AppError(`The AI workflow failed to produce a response: ${message}`, 500, ERROR_CODES.INTERNAL_SERVER_ERROR);
    }
  }
}

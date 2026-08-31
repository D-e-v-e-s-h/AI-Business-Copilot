import type { CancellationOptions } from "../../../../../shared/types/cancellation.js";
import type { OpenApiParameter, Tool } from "../../../tools/domain/entities/tool.entity.js";
import type { ConversationContextMessage, IntentType } from "../types/graph-state.js";

export type IntentAnalysisResult = Extract<IntentType, "NO_TOOL" | "SINGLE_TOOL">;

export type ToolCandidateSummary = {
  toolId: string;
  toolName: string;
  description: string;
  keywords: string[];
};

export type ParameterExtractionInput = {
  userMessage: string;
  parameters: OpenApiParameter[];
};

export type ResponseGenerationInput = {
  userMessage: string;
  /**
   * Chapter 8 "Final Response Generation": OpenAI receives the current user
   * query, the relevant conversation context, and the tool/API result. Oldest
   * message first; excludes the current `userMessage`, which is passed above.
   */
  conversationContext: ConversationContextMessage[];
  intent: IntentType;
  selectedTool: Tool | null;
  toolParameters: Record<string, unknown>;
  missingParameters: string[];
  /** Chapter 8 "Final Response Generation": OpenAI receives the tool/API result. */
  toolResults: unknown;
  /**
   * Set when the tool ran but the Main Application API call failed. A boolean
   * rather than the underlying error, so no internal API/credential detail is
   * ever sent to OpenAI or leaked into the user-facing answer.
   */
  toolExecutionFailed: boolean;
};

/**
 * The OpenAI abstraction the LangGraph workflow reasons through (Chapter 8:
 * Intent Analysis, OpenAI Tool Selection, Parameter Extraction, OpenAI Response
 * Generation). Domain/use-case code depends only on this interface — never on
 * the `openai` package directly (Milestone 11 rule 7).
 *
 * Response Validation deliberately has no method here: Chapter 8 says "Do not
 * use another LLM call merely for this lightweight validation" — it is pure
 * domain logic instead (see response-validator.service.ts).
 */
export interface AiLanguageModel {
  analyzeIntent(input: { userMessage: string }, options?: CancellationOptions): Promise<IntentAnalysisResult>;

  /** Returns the selected candidate's toolId, or null when none of them fit. */
  selectTool(
    input: { userMessage: string; candidates: ToolCandidateSummary[] },
    options?: CancellationOptions
  ): Promise<string | null>;

  extractParameters(input: ParameterExtractionInput, options?: CancellationOptions): Promise<Record<string, unknown>>;

  generateResponse(input: ResponseGenerationInput, options?: CancellationOptions): Promise<string>;
}

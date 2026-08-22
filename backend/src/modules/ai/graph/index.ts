import { env } from "../../../config/env.js";
import { getOpenAiClient } from "../../../infrastructure/llm/openai-client.js";
import { LangGraphAiWorkflow } from "../../../infrastructure/llm/langgraph-ai-workflow.js";
import { OpenAiLanguageModel } from "../../../infrastructure/llm/openai-language-model.js";
import { getExecuteToolUseCase, getSearchToolsUseCase } from "../tools/index.js";
import type { AiWorkflowPort } from "./domain/ports/ai-workflow.js";
import { RunAiWorkflowUseCase } from "./usecase/run-ai-workflow.usecase.js";

let workflow: AiWorkflowPort | undefined;

/**
 * Lazily-built composition root, deliberately not constructed at module
 * import time so consumers can defer importing this file until actually
 * needed — keeps OpenAI/env wiring out of code paths that inject fakes
 * (tests always pass their own AiWorkflowPort instance), matching the
 * pattern used by modules/ai/tools/index.ts and modules/integrations/index.ts.
 */
const getWorkflow = (): AiWorkflowPort => {
  workflow ??= new LangGraphAiWorkflow(
    new OpenAiLanguageModel(getOpenAiClient(), env.OPENAI_MODEL),
    getSearchToolsUseCase(),
    getExecuteToolUseCase()
  );

  return workflow;
};

export const getRunAiWorkflowUseCase = (): RunAiWorkflowUseCase => new RunAiWorkflowUseCase(getWorkflow());

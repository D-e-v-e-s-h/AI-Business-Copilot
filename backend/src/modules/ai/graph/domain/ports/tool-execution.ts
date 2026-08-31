import type { CancellationOptions } from "../../../../../shared/types/cancellation.js";
import type { ToolExecutionResult } from "../../../tools/domain/ports/tool-executor.js";
import type { ExecuteToolInput } from "../../../tools/usecase/execute-tool.usecase.js";

/**
 * Connects the workflow's "API Client" node to Milestone 14's tool execution.
 * Deliberately the same shape as `ExecuteToolUseCase.execute` so the
 * composition root wires the real use case straight through — the same pattern
 * `ToolSearchPort` uses for the Tool Registry, and the reason the executor is
 * reusable by the future Reports module without depending on LangGraph.
 */
export interface ToolExecutionPort {
  execute(input: ExecuteToolInput, options?: CancellationOptions): Promise<ToolExecutionResult>;
}

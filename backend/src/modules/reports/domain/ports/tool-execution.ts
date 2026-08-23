import type { ToolExecutionResult } from "../../../ai/tools/domain/ports/tool-executor.js";

/**
 * The narrow application-layer port through which Reports reuses Milestone 14's
 * Tool Execution. Deliberately shaped exactly like `ExecuteToolUseCase.execute`
 * so the composition root wires that real use case straight through — Reports
 * therefore inherits M14's tool/application validation, Integration resolution,
 * credential handling, error policy and retry budget without re-implementing or
 * duplicating any of it, and without depending on HTTP infrastructure.
 */
export interface ToolExecutionPort {
  execute(input: {
    companyId: string;
    applicationId: string;
    toolId: string;
    parameters: Record<string, unknown>;
  }): Promise<ToolExecutionResult>;
}

/**
 * Application-scoped tool lookup, shaped like `GetToolByIdUseCase.execute`.
 * Used to confirm a mapped toolId really belongs to the report's application
 * before any call is attempted, so a misconfigured or cross-application mapping
 * reports a precise reason instead of surfacing as a generic execution failure.
 */
export interface ToolLookupPort {
  execute(applicationId: string, toolId: string): Promise<{ applicationId: string } | null>;
}

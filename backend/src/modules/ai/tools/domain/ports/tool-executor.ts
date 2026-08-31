import type { CancellationOptions } from "../../../../../shared/types/cancellation.js";
import type {
  AuthenticationType,
  IntegrationCredentials
} from "../../../../integrations/domain/entities/integration.entity.js";
import type { Tool } from "../entities/tool.entity.js";

/**
 * The connection details of the owning Integration needed to actually call the
 * customer's Main Application API. Structurally the same subset Milestone 8's
 * `ConnectionTestTarget` uses — both describe "how to reach and authenticate
 * against this application".
 */
export type ToolExecutionTarget = {
  baseApiUrl: string;
  authenticationType: AuthenticationType;
  credentials: IntegrationCredentials | null;
};

export type ToolExecutionRequest = {
  tool: Tool;
  /** Parameter values already extracted and validated by the caller. */
  parameters: Record<string, unknown>;
  target: ToolExecutionTarget;
};

export type ToolExecutionSuccess = {
  success: true;
  statusCode: number;
  /** The parsed Main Application API response body. */
  data: unknown;
  attempts: number;
};

export type ToolExecutionFailure = {
  success: false;
  /** null when the request never produced an HTTP response (timeout / unreachable host). */
  statusCode: number | null;
  message: string;
  attempts: number;
};

export type ToolExecutionResult = ToolExecutionSuccess | ToolExecutionFailure;

/**
 * The "API Client" box of the Excalidraw LangGraph diagram: executes one
 * generated tool against the owning Integration's Main Application API.
 *
 * Defined here in the Tool Registry module's domain layer (not inside
 * `ai/graph`) so it stays reusable by every consumer of generated tools —
 * Chat/LangGraph today, the Reports module later — and so application code
 * never depends on `fetch` or any HTTP client directly. Implemented in
 * infrastructure by `HttpToolExecutor`.
 */
export interface ToolExecutorPort {
  execute(request: ToolExecutionRequest, options?: CancellationOptions): Promise<ToolExecutionResult>;
}

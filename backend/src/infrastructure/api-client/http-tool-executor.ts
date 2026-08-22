import { TOOL_EXECUTION_TIMEOUT_MS } from "../../modules/ai/tools/domain/constants/tool-execution.constants.js";
import type {
  ToolExecutionRequest,
  ToolExecutionResult,
  ToolExecutorPort
} from "../../modules/ai/tools/domain/ports/tool-executor.js";
import { shouldRetryToolExecution } from "../../modules/ai/tools/domain/services/tool-execution-policy.service.js";
import {
  buildToolHttpRequest,
  ToolRequestBuildError,
  type ToolHttpRequest
} from "../../modules/ai/tools/domain/services/tool-request-builder.service.js";
import { isExecutableAuthenticationType } from "../../modules/integrations/domain/services/integration-authentication.service.js";

type AttemptOutcome =
  | { kind: "response"; statusCode: number; ok: boolean; data: unknown }
  | { kind: "transport"; message: string };

/**
 * Reads the Main Application's response body. JSON is parsed; anything else is
 * kept as trimmed text, so a non-JSON API still yields usable data for the
 * OpenAI response-generation step rather than failing the whole call.
 */
const readBody = async (response: Response): Promise<unknown> => {
  const raw = await response.text();

  if (raw.trim().length === 0) {
    return null;
  }

  const contentType = response.headers.get("content-type") ?? "";

  if (contentType.includes("json")) {
    try {
      return JSON.parse(raw) as unknown;
    } catch {
      return raw.trim();
    }
  }

  return raw.trim();
};

const attempt = async (request: ToolHttpRequest): Promise<AttemptOutcome> => {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), TOOL_EXECUTION_TIMEOUT_MS);

  try {
    const response = await fetch(request.url, {
      method: request.method,
      headers: request.headers,
      body: request.body ?? undefined,
      signal: controller.signal
    });

    return { kind: "response", statusCode: response.status, ok: response.ok, data: await readBody(response) };
  } catch (error) {
    return { kind: "transport", message: error instanceof Error ? error.message : "The request could not be completed." };
  } finally {
    clearTimeout(timeout);
  }
};

/**
 * The Excalidraw "API Client": calls the customer's Main Application API for
 * one generated tool.
 *
 * Only the transport lives here — parameter placement, URL assembly, and
 * credential application come from the pure domain request builder, and the
 * retry decision from the pure Chapter 8 error policy. Retries are immediate
 * (the frozen architecture specifies a retry bound, not a backoff schedule)
 * and hard-bounded by MAX_TOOL_EXECUTION_RETRIES, so no infinite loop is
 * possible.
 *
 * Never throws: every failure becomes a `ToolExecutionResult` failure so the
 * calling workflow can still answer the user.
 */
export class HttpToolExecutor implements ToolExecutorPort {
  public async execute(request: ToolExecutionRequest): Promise<ToolExecutionResult> {
    // Fails closed here as well as in ExecuteToolUseCase: this port is meant to
    // be reused (the future Reports module), and `buildAuthenticationHeaders`
    // contributes no headers for OAUTH2 — so without this guard a direct
    // caller would silently send an *unauthenticated* request.
    if (!isExecutableAuthenticationType(request.target.authenticationType)) {
      return {
        success: false,
        statusCode: null,
        message: `The application's "${request.target.authenticationType}" authentication is not supported for tool execution.`,
        attempts: 0
      };
    }

    let httpRequest: ToolHttpRequest;

    try {
      httpRequest = buildToolHttpRequest(request.tool, request.parameters, request.target);
    } catch (error) {
      return {
        success: false,
        statusCode: null,
        message: error instanceof ToolRequestBuildError ? error.message : "The tool request could not be built.",
        attempts: 0
      };
    }

    let attempts = 0;

    for (;;) {
      const outcome = await attempt(httpRequest);
      attempts += 1;

      if (outcome.kind === "response" && outcome.ok) {
        return { success: true, statusCode: outcome.statusCode, data: outcome.data, attempts };
      }

      const statusCode = outcome.kind === "response" ? outcome.statusCode : null;

      if (!shouldRetryToolExecution(statusCode, attempts)) {
        return {
          success: false,
          statusCode,
          message:
            outcome.kind === "response"
              ? `The application API responded with HTTP ${outcome.statusCode}.`
              : outcome.message,
          attempts
        };
      }
    }
  }
}

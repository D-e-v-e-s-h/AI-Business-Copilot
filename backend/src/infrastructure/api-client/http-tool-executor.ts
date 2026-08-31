import type { CancellationOptions } from "../../shared/types/cancellation.js";
import {
  MAX_TOOL_EXECUTION_RESPONSE_BYTES,
  TOOL_EXECUTION_TIMEOUT_MS
} from "../../modules/ai/tools/domain/constants/tool-execution.constants.js";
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
import {
  isNonRetryableOutboundFailure,
  OutboundRequestError,
  safeHttpsRequest,
  type SafeHttpsRequester
} from "./safe-http-client.js";

type AttemptOutcome =
  | { kind: "response"; statusCode: number; ok: boolean; data: unknown }
  | { kind: "transport"; message: string }
    /**
   * A destination the policy refuses, or a response past the size cap. Never
   * retried: an identical request cannot produce a different outcome.
   */
  | { kind: "refused"; message: string };

/**
 * Reads the Main Application's response body. JSON is parsed; anything else is
 * kept as trimmed text, so a non-JSON API still yields usable data for the
 * OpenAI response-generation step rather than failing the whole call.
 */
const readBody = (raw: string, contentType: string): unknown => {
  if (raw.trim().length === 0) {
    return null;
  }

  if (contentType.includes("json")) {
    try {
      return JSON.parse(raw) as unknown;
    } catch {
      return raw.trim();
    }
  }

  return raw.trim();
};

const attempt = async (
  request: ToolHttpRequest,
  requester: SafeHttpsRequester,
  options?: CancellationOptions
): Promise<AttemptOutcome> => {
  try {
    // Milestone 31. The customer's `baseApiUrl` reaches the network only here,
    // and only through the guarded client — this response body is fed into an
    // OpenAI prompt and into scheduled report sections, so an unconstrained
    // destination is an exfiltration path and not merely a probe.
    const response = await requester({
      url: request.url,
      method: request.method,
      headers: request.headers,
      body: request.body,
      timeoutMs: TOOL_EXECUTION_TIMEOUT_MS,
      maxResponseBytes: MAX_TOOL_EXECUTION_RESPONSE_BYTES,
      label: "tool-execution",
      // Milestone 37. The chat turn's deadline, when it has one. It cancels the
      // in-flight socket; it does not change TOOL_EXECUTION_TIMEOUT_MS or the
      // Chapter 8 retry bound, both of which still apply exactly as before.
      ...(options?.signal ? { signal: options.signal } : {})
    });

    return {
      kind: "response",
      statusCode: response.status,
      ok: response.status >= 200 && response.status < 300,
      data: readBody(response.body, response.contentType)
    };
  } catch (error) {
    // A refused destination, or a response past the size cap: neither becomes
    // acceptable by asking again, so neither spends the Chapter 8 budget.
    if (isNonRetryableOutboundFailure(error)) {
      return { kind: "refused", message: (error as OutboundRequestError).message };
    }

    // Stable text only: this reaches the workflow, and from there the user.
    return {
      kind: "transport",
      message:
        error instanceof OutboundRequestError ? error.message : "The application API could not be reached."
    };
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
  public constructor(private readonly requester: SafeHttpsRequester = safeHttpsRequest) {}

  public async execute(request: ToolExecutionRequest, options?: CancellationOptions): Promise<ToolExecutionResult> {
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
      const outcome = await attempt(httpRequest, this.requester, options);
      attempts += 1;

      if (outcome.kind === "response" && outcome.ok) {
        return { success: true, statusCode: outcome.statusCode, data: outcome.data, attempts };
      }

      // A refused destination is final. Retrying it would spend the Chapter 8
      // budget on a request that can never be permitted.
      if (outcome.kind === "refused") {
        return { success: false, statusCode: null, message: outcome.message, attempts };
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

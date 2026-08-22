import { isExecutableAuthenticationType } from "../../../integrations/domain/services/integration-authentication.service.js";
import type { IntegrationLookup } from "../domain/ports/integration-lookup.js";
import type { ToolExecutionResult, ToolExecutorPort } from "../domain/ports/tool-executor.js";
import type { ToolRegistryRepository } from "../domain/repository/tool-registry.repository.js";
import { findMissingRequiredParameters } from "../domain/services/required-parameter.service.js";

export type ExecuteToolInput = {
  companyId: string;
  applicationId: string;
  toolId: string;
  parameters: Record<string, unknown>;
};

const failure = (message: string): ToolExecutionResult => ({
  success: false,
  statusCode: null,
  message,
  attempts: 0
});

/**
 * Chapter 8 "Tool Security": verify the tool belongs to the current
 * application, resolve the owning Integration (tenant-scoped), validate
 * parameters, then execute the API.
 *
 * Tool execution is internal — there is no execute-tool REST endpoint and no
 * dedicated AI permission for it, so this returns a `ToolExecutionResult`
 * rather than throwing HTTP-flavored `AppError`s: every caller (the LangGraph
 * workflow today, the Reports module later) still needs to produce a useful
 * answer when a tool call fails, and must not have the whole request aborted
 * by an exception. This mirrors `GetToolByIdUseCase` returning null instead of
 * throwing.
 *
 * The user's AI permission check is deliberately not performed here: no
 * per-tool permission exists in the frozen permission matrix, and the Main
 * Application remains the final authority over its own data access
 * (Chapter 8 / frozen rule 10) — it authenticates the configured credentials
 * and enforces its own access rules on every call.
 */
export class ExecuteToolUseCase {
  public constructor(
    private readonly toolRegistryRepository: ToolRegistryRepository,
    private readonly integrationLookup: IntegrationLookup,
    private readonly toolExecutor: ToolExecutorPort
  ) {}

  public async execute(input: ExecuteToolInput): Promise<ToolExecutionResult> {
    // Application-scoped lookup: a tool can never be resolved outside its owning application.
    const tool = await this.toolRegistryRepository.getById(input.applicationId, input.toolId);

    if (!tool || tool.applicationId !== input.applicationId) {
      return failure("The requested tool does not exist for this application.");
    }

    const missingParameters = findMissingRequiredParameters(tool.parameters, input.parameters);

    if (missingParameters.length > 0) {
      return failure(`Missing required parameter(s): ${missingParameters.join(", ")}.`);
    }

    // Throws 404 NOT_FOUND for a missing or cross-company applicationId (Milestone 8).
    const integration = await this.integrationLookup.execute(input.companyId, input.applicationId).catch(() => null);

    if (!integration) {
      return failure("The application this tool belongs to could not be resolved.");
    }

    // An owner who deactivated an integration expects the Copilot to stop
    // calling that application; generate-tools always leaves a usable
    // integration ACTIVE, so this only blocks explicitly disabled ones.
    if (integration.status !== "ACTIVE") {
      return failure("The application this tool belongs to is not active.");
    }

    if (!isExecutableAuthenticationType(integration.authenticationType)) {
      // Never fall through to an unauthenticated call — see
      // EXECUTABLE_AUTHENTICATION_TYPES for why OAUTH2 cannot be applied.
      return failure(
        `The application's "${integration.authenticationType}" authentication is not supported for tool execution.`
      );
    }

    return this.toolExecutor.execute({
      tool,
      parameters: input.parameters,
      target: {
        baseApiUrl: integration.baseApiUrl,
        authenticationType: integration.authenticationType,
        credentials: integration.credentials
      }
    });
  }
}

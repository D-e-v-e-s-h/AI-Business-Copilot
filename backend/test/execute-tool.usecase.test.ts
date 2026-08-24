import assert from "node:assert/strict";
import test from "node:test";

import type { Tool } from "../src/modules/ai/tools/domain/entities/tool.entity.js";
import type { IntegrationLookup } from "../src/modules/ai/tools/domain/ports/integration-lookup.js";
import type {
  ToolExecutionRequest,
  ToolExecutionResult,
  ToolExecutorPort
} from "../src/modules/ai/tools/domain/ports/tool-executor.js";
import type { ToolRegistryRepository } from "../src/modules/ai/tools/domain/repository/tool-registry.repository.js";
import { ExecuteToolUseCase } from "../src/modules/ai/tools/usecase/execute-tool.usecase.js";
import { AppError } from "../src/shared/errors/app-error.js";
import { ERROR_CODES } from "../src/shared/errors/error-codes.js";
import type { Integration } from "../src/modules/integrations/domain/entities/integration.entity.js";

const tool: Tool = {
  toolId: "tool-1",
  toolName: "getProduct",
  description: "Get one product",
  endpoint: "/products/{sku}",
  method: "GET",
  parameters: [{ name: "sku", in: "path", required: true, type: "string" }],
  keywords: [],
  applicationId: "app-1"
};

const integration = (overrides: Partial<Integration> = {}): Integration => ({
  integrationId: "app-1",
  companyId: "company-1",
  applicationName: "Inventory ERP",
  applicationType: "INVENTORY",
  baseApiUrl: "https://inventory.company.com/api",
  swaggerUrl: "https://inventory.company.com/swagger.json",
  authenticationType: "BEARER",
  credentials: { bearerToken: "secret-token" },
  injectSettings: false,
  settingsPath: null,
  swaggerHash: "hash",
  status: "ACTIVE",
  lastSyncedAt: null,
  createdAt: "2026-08-01T00:00:00.000Z",
  updatedAt: "2026-08-01T00:00:00.000Z",
  ...overrides
});

const fakeRegistry = (found: Tool | null): ToolRegistryRepository & { getByIdCalls: Array<[string, string]> } => {
  const getByIdCalls: Array<[string, string]> = [];

  return {
    getByIdCalls,
    registerTools: async () => undefined,
    listByApplication: async () => [],
    getById: async (applicationId, toolId) => {
      getByIdCalls.push([applicationId, toolId]);
      return found;
    },
    search: async () => [],
    removeByApplication: async () => undefined
  };
};

const fakeLookup = (result: Integration | Error): IntegrationLookup => ({
  execute: async () => {
    if (result instanceof Error) {
      throw result;
    }

    return result;
  }
});

const success: ToolExecutionResult = { success: true, statusCode: 200, data: { sku: "ABC" }, attempts: 1 };

const fakeExecutor = (result: ToolExecutionResult = success): ToolExecutorPort & { calls: ToolExecutionRequest[] } => {
  const calls: ToolExecutionRequest[] = [];

  return {
    calls,
    execute: async (request) => {
      calls.push(request);
      return result;
    }
  };
};

const input = { companyId: "company-1", applicationId: "app-1", toolId: "tool-1", parameters: { sku: "ABC" } };

test("resolves the tool application-scoped and executes it against the Integration's baseApiUrl and credentials", async () => {
  const registry = fakeRegistry(tool);
  const executor = fakeExecutor();
  const useCase = new ExecuteToolUseCase(registry, fakeLookup(integration()), executor);

  const result = await useCase.execute(input);

  assert.deepEqual(result, success);
  assert.deepEqual(registry.getByIdCalls, [["app-1", "tool-1"]]);
  assert.equal(executor.calls.length, 1);
  assert.deepEqual(executor.calls[0]!.tool, tool);
  assert.deepEqual(executor.calls[0]!.parameters, { sku: "ABC" });
  assert.deepEqual(executor.calls[0]!.target, {
    baseApiUrl: "https://inventory.company.com/api",
    authenticationType: "BEARER",
    credentials: { bearerToken: "secret-token" }
  });
});

test("fails without executing when the tool does not exist for the application", async () => {
  const executor = fakeExecutor();
  const useCase = new ExecuteToolUseCase(fakeRegistry(null), fakeLookup(integration()), executor);

  const result = await useCase.execute(input);

  assert.equal(result.success, false);
  assert.match(result.success ? "" : result.message, /does not exist for this application/);
  assert.equal(executor.calls.length, 0);
});

test("fails without executing when a tool belongs to a different application (Tool Security)", async () => {
  const foreignTool: Tool = { ...tool, applicationId: "app-2" };
  const executor = fakeExecutor();
  const useCase = new ExecuteToolUseCase(fakeRegistry(foreignTool), fakeLookup(integration()), executor);

  const result = await useCase.execute(input);

  assert.equal(result.success, false);
  assert.equal(executor.calls.length, 0);
});

test("fails without executing when a required parameter is missing — never guesses", async () => {
  const executor = fakeExecutor();
  const useCase = new ExecuteToolUseCase(fakeRegistry(tool), fakeLookup(integration()), executor);

  const result = await useCase.execute({ ...input, parameters: {} });

  assert.equal(result.success, false);
  assert.match(result.success ? "" : result.message, /Missing required parameter\(s\): sku/);
  assert.equal(executor.calls.length, 0);
});

test("fails without executing when the Integration cannot be resolved for the company (tenant isolation)", async () => {
  const executor = fakeExecutor();
  const useCase = new ExecuteToolUseCase(
    fakeRegistry(tool),
    fakeLookup(new AppError("Integration not found.", 404, ERROR_CODES.NOT_FOUND)),
    executor
  );

  const result = await useCase.execute(input);

  assert.equal(result.success, false);
  assert.match(result.success ? "" : result.message, /could not be resolved/);
  assert.equal(executor.calls.length, 0);
});

/**
 * The execution status rule separates owner intent from synchronization health:
 * PENDING/INACTIVE block execution, ACTIVE/FAILED permit it. FAILED records only
 * that the last Swagger sync failed (Milestone 18) — the tools in Redis are
 * still the last known-good set, so refusing them would escalate a Swagger-host
 * outage into a total Copilot outage for that application.
 */

test("executes normally for an ACTIVE integration", async () => {
  const executor = fakeExecutor();
  const useCase = new ExecuteToolUseCase(fakeRegistry(tool), fakeLookup(integration({ status: "ACTIVE" })), executor);

  const result = await useCase.execute(input);

  assert.equal(result.success, true);
  assert.equal(executor.calls.length, 1);
});

test("still executes for a FAILED integration — a failed Swagger sync does not disable last-known-good tools", async () => {
  const executor = fakeExecutor();
  const useCase = new ExecuteToolUseCase(fakeRegistry(tool), fakeLookup(integration({ status: "FAILED" })), executor);

  const result = await useCase.execute(input);

  assert.equal(result.success, true);
  assert.equal(executor.calls.length, 1);
  assert.equal(executor.calls[0]!.tool.toolId, "tool-1");
});

test("a FAILED integration still applies its configured credentials, unchanged", async () => {
  const executor = fakeExecutor();
  const useCase = new ExecuteToolUseCase(fakeRegistry(tool), fakeLookup(integration({ status: "FAILED" })), executor);

  await useCase.execute(input);

  assert.deepEqual(executor.calls[0]!.target, {
    baseApiUrl: "https://inventory.company.com/api",
    authenticationType: "BEARER",
    credentials: { bearerToken: "secret-token" }
  });
});

test("fails without executing when the owning Integration is INACTIVE (owner switched it off)", async () => {
  const executor = fakeExecutor();
  const useCase = new ExecuteToolUseCase(fakeRegistry(tool), fakeLookup(integration({ status: "INACTIVE" })), executor);

  const result = await useCase.execute(input);

  assert.equal(result.success, false);
  assert.match(result.success ? "" : result.message, /not active/);
  assert.equal(executor.calls.length, 0);
});

test("fails without executing when the owning Integration is PENDING (tools were never generated)", async () => {
  const executor = fakeExecutor();
  const useCase = new ExecuteToolUseCase(fakeRegistry(tool), fakeLookup(integration({ status: "PENDING" })), executor);

  const result = await useCase.execute(input);

  assert.equal(result.success, false);
  assert.match(result.success ? "" : result.message, /not active/);
  assert.equal(executor.calls.length, 0);
});

test("a FAILED integration is still refused when its authentication type is unsupported (security unchanged)", async () => {
  const executor = fakeExecutor();
  const useCase = new ExecuteToolUseCase(
    fakeRegistry(tool),
    fakeLookup(
      integration({
        status: "FAILED",
        authenticationType: "OAUTH2",
        credentials: { clientId: "id", clientSecret: "secret", tokenUrl: "https://auth.example.com/token" }
      })
    ),
    executor
  );

  const result = await useCase.execute(input);

  assert.equal(result.success, false);
  assert.match(result.success ? "" : result.message, /OAUTH2/);
  assert.equal(executor.calls.length, 0);
});

test("a FAILED integration is still subject to tool security and tenant isolation", async () => {
  const executor = fakeExecutor();

  // Cross-application tool: refused before the integration status is even read.
  const foreignTool = { ...tool, applicationId: "app-2" };
  const crossApplication = await new ExecuteToolUseCase(
    fakeRegistry(foreignTool),
    fakeLookup(integration({ status: "FAILED" })),
    executor
  ).execute(input);

  // Cross-tenant lookup failure: still refused for a FAILED integration.
  const crossTenant = await new ExecuteToolUseCase(
    fakeRegistry(tool),
    fakeLookup(new AppError("Integration not found.", 404, ERROR_CODES.NOT_FOUND)),
    executor
  ).execute(input);

  // Missing required parameter: still never guessed for a FAILED integration.
  const missingParameter = await new ExecuteToolUseCase(
    fakeRegistry(tool),
    fakeLookup(integration({ status: "FAILED" })),
    executor
  ).execute({ ...input, parameters: {} });

  assert.equal(crossApplication.success, false);
  assert.equal(crossTenant.success, false);
  assert.equal(missingParameter.success, false);
  assert.equal(executor.calls.length, 0, "no outbound request may be made in any of these cases");
});

test("refuses to execute an OAUTH2 integration rather than calling it unauthenticated", async () => {
  const executor = fakeExecutor();
  const oauthIntegration = integration({
    authenticationType: "OAUTH2",
    credentials: { clientId: "client", clientSecret: "secret", tokenUrl: "https://example.com/token" }
  });
  const useCase = new ExecuteToolUseCase(fakeRegistry(tool), fakeLookup(oauthIntegration), executor);

  const result = await useCase.execute(input);

  assert.equal(result.success, false);
  assert.match(result.success ? "" : result.message, /"OAUTH2" authentication is not supported/);
  assert.equal(executor.calls.length, 0);
});

test("executes a NONE-authentication integration", async () => {
  const executor = fakeExecutor();
  const useCase = new ExecuteToolUseCase(
    fakeRegistry(tool),
    fakeLookup(integration({ authenticationType: "NONE", credentials: null })),
    executor
  );

  const result = await useCase.execute(input);

  assert.equal(result.success, true);
  assert.deepEqual(executor.calls[0]!.target.credentials, null);
});

test("returns the executor's failure result unchanged rather than throwing", async () => {
  const failure: ToolExecutionResult = {
    success: false,
    statusCode: 500,
    message: "The application API responded with HTTP 500.",
    attempts: 3
  };
  const useCase = new ExecuteToolUseCase(fakeRegistry(tool), fakeLookup(integration()), fakeExecutor(failure));

  assert.deepEqual(await useCase.execute(input), failure);
});

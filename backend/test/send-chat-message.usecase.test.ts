import assert from "node:assert/strict";
import test from "node:test";

import type { AiWorkflowInput } from "../src/modules/ai/graph/domain/ports/ai-workflow.js";
import type { GraphState } from "../src/modules/ai/graph/domain/types/graph-state.js";
import type { AiWorkflowRunner } from "../src/modules/chat/domain/ports/ai-workflow-runner.js";
import type { ApplicationLookup } from "../src/modules/chat/domain/ports/application-lookup.js";
import { SendChatMessageUseCase } from "../src/modules/chat/usecase/send-chat-message.usecase.js";

const baseState: GraphState = {
  userMessage: "What is my order status?",
  companyId: "company-1",
  applicationId: "app-1",
  userId: "user-1",
  intent: "NO_TOOL",
  selectedTools: [],
  toolParameters: {},
  missingParameters: [],
  finalResponse: "Here is your answer.",
  retryCount: 0,
  errors: []
};

const fakeApplicationLookup = (found = true): ApplicationLookup & { calls: Array<[string, string]> } => {
  const calls: Array<[string, string]> = [];

  return {
    calls,
    execute: async (companyId, applicationId) => {
      calls.push([companyId, applicationId]);

      if (!found) {
        const { AppError } = await import("../src/shared/errors/app-error.js");
        throw new AppError("Integration not found.", 404);
      }

      return { integrationId: applicationId };
    }
  };
};

const fakeWorkflowRunner = (run: (input: AiWorkflowInput) => Promise<GraphState>): AiWorkflowRunner & { calls: AiWorkflowInput[] } => {
  const calls: AiWorkflowInput[] = [];

  return {
    calls,
    execute: async (input) => {
      calls.push(input);
      return run(input);
    }
  };
};

test("validates the application before running the workflow, then returns the final response", async () => {
  const applicationLookup = fakeApplicationLookup(true);
  const workflowRunner = fakeWorkflowRunner(async (input) => ({ ...baseState, userId: input.userId }));
  const useCase = new SendChatMessageUseCase(applicationLookup, workflowRunner);

  const result = await useCase.execute({ message: "What is my order status?", companyId: "company-1", applicationId: "app-1", userId: "user-1" });

  assert.deepEqual(result, { message: "Here is your answer." });
  assert.deepEqual(applicationLookup.calls, [["company-1", "app-1"]]);
  assert.deepEqual(workflowRunner.calls, [
    { userMessage: "What is my order status?", companyId: "company-1", applicationId: "app-1", userId: "user-1" }
  ]);
});

test("propagates a 404 from the application lookup without running the workflow", async () => {
  const applicationLookup = fakeApplicationLookup(false);
  const workflowRunner = fakeWorkflowRunner(async () => baseState);
  const useCase = new SendChatMessageUseCase(applicationLookup, workflowRunner);

  await assert.rejects(
    () => useCase.execute({ message: "hi", companyId: "company-1", applicationId: "missing-app", userId: "user-1" }),
    (error: unknown) => {
      assert.equal((error as { statusCode?: number }).statusCode, 404);
      return true;
    }
  );
  assert.equal(workflowRunner.calls.length, 0);
});

test("throws 500 INTERNAL_SERVER_ERROR when the workflow produces no final response", async () => {
  const applicationLookup = fakeApplicationLookup(true);
  const workflowRunner = fakeWorkflowRunner(async () => ({ ...baseState, finalResponse: null }));
  const useCase = new SendChatMessageUseCase(applicationLookup, workflowRunner);

  await assert.rejects(
    () => useCase.execute({ message: "hi", companyId: "company-1", applicationId: "app-1", userId: "user-1" }),
    (error: unknown) => {
      assert.equal((error as { statusCode?: number }).statusCode, 500);
      assert.equal((error as { code?: string }).code, "INTERNAL_SERVER_ERROR");
      return true;
    }
  );
});

test("propagates a workflow failure unchanged", async () => {
  const applicationLookup = fakeApplicationLookup(true);
  const workflowRunner = fakeWorkflowRunner(async () => {
    throw new Error("langgraph exploded");
  });
  const useCase = new SendChatMessageUseCase(applicationLookup, workflowRunner);

  await assert.rejects(
    () => useCase.execute({ message: "hi", companyId: "company-1", applicationId: "app-1", userId: "user-1" }),
    /langgraph exploded/
  );
});

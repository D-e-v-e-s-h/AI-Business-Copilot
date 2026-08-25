import assert from "node:assert/strict";
import test from "node:test";

import type { AiWorkflowInput, AiWorkflowPort } from "../src/modules/ai/graph/domain/ports/ai-workflow.js";
import type { GraphState } from "../src/modules/ai/graph/domain/types/graph-state.js";
import { RunAiWorkflowUseCase } from "../src/modules/ai/graph/usecase/run-ai-workflow.usecase.js";

const baseInput: AiWorkflowInput = {
  userMessage: "What is my order status?",
  conversationId: "conv-1",
  companyId: "company-1",
  applicationId: "app-1",
  userId: "user-1",
  conversationContext: []
};

const baseState: GraphState = {
  userMessage: baseInput.userMessage,
  conversationId: baseInput.conversationId,
  companyId: baseInput.companyId,
  applicationId: baseInput.applicationId,
  userId: baseInput.userId,
  conversationContext: [],
  intent: "NO_TOOL",
  selectedTools: [],
  toolParameters: {},
  missingParameters: [],
  toolResults: null,
  toolExecutionFailed: false,
  finalResponse: "Here is your answer.",
  retryCount: 0,
  errors: []
};

const fakeWorkflow = (run: (input: AiWorkflowInput) => Promise<GraphState>): AiWorkflowPort => ({ run });

test("delegates to the workflow port and returns its GraphState", async () => {
  const useCase = new RunAiWorkflowUseCase(fakeWorkflow(async (input) => ({ ...baseState, userId: input.userId })));

  const result = await useCase.execute(baseInput);

  assert.equal(result.finalResponse, "Here is your answer.");
  assert.equal(result.userId, "user-1");
});

test("rejects an empty userMessage with 400 VALIDATION_ERROR without invoking the workflow", async () => {
  let called = false;
  const useCase = new RunAiWorkflowUseCase(
    fakeWorkflow(async () => {
      called = true;
      return baseState;
    })
  );

  await assert.rejects(
    () => useCase.execute({ ...baseInput, userMessage: "   " }),
    (error: unknown) => {
      assert.equal((error as { statusCode?: number }).statusCode, 400);
      assert.equal((error as { code?: string }).code, "VALIDATION_ERROR");
      return true;
    }
  );
  assert.equal(called, false);
});

test("translates an unexpected workflow failure into 500 INTERNAL_SERVER_ERROR", async () => {
  const useCase = new RunAiWorkflowUseCase(
    fakeWorkflow(async () => {
      throw new Error("langgraph exploded");
    })
  );

  await assert.rejects(
    () => useCase.execute(baseInput),
    (error: unknown) => {
      assert.equal((error as { statusCode?: number }).statusCode, 500);
      assert.equal((error as { code?: string }).code, "INTERNAL_SERVER_ERROR");
      assert.match((error as Error).message, /langgraph exploded/);
      return true;
    }
  );
});

test("passes an AppError thrown by the workflow through unchanged", async () => {
  const { AppError } = await import("../src/shared/errors/app-error.js");
  const useCase = new RunAiWorkflowUseCase(
    fakeWorkflow(async () => {
      throw new AppError("Application not found.", 404);
    })
  );

  await assert.rejects(
    () => useCase.execute(baseInput),
    (error: unknown) => {
      assert.equal((error as { statusCode?: number }).statusCode, 404);
      return true;
    }
  );
});

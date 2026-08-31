import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer, request as httpRequest, type Server } from "node:http";
import test from "node:test";

import express from "express";

import { OPENAI_MAX_RETRIES, OPENAI_REQUEST_TIMEOUT_MS } from "../src/config/openai.js";
import { HttpToolExecutor } from "../src/infrastructure/api-client/http-tool-executor.js";
import {
  isNonRetryableOutboundFailure,
  OutboundRequestError,
  outboundFailureMessage,
  type SafeHttpsRequest,
  type SafeHttpsResponse
} from "../src/infrastructure/api-client/safe-http-client.js";
import { LangGraphAiWorkflow } from "../src/infrastructure/llm/langgraph-ai-workflow.js";
import type { AiWorkflowInput } from "../src/modules/ai/graph/domain/ports/ai-workflow.js";
import type { AiLanguageModel } from "../src/modules/ai/graph/domain/ports/language-model.js";
import type { ToolExecutionPort } from "../src/modules/ai/graph/domain/ports/tool-execution.js";
import type { ToolSearchPort } from "../src/modules/ai/graph/domain/ports/tool-search.js";
import type { GraphState } from "../src/modules/ai/graph/domain/types/graph-state.js";
import { MAX_TOOL_EXECUTION_RETRIES, TOOL_EXECUTION_TIMEOUT_MS } from "../src/modules/ai/tools/domain/constants/tool-execution.constants.js";
import type { ToolExecutionTarget } from "../src/modules/ai/tools/domain/ports/tool-executor.js";
import { sendChatMessageController } from "../src/modules/chat/controller/chat.controller.js";
import { AI_MESSAGE_FAILURE_CONTENT, CHAT_REQUEST_DEADLINE_MS } from "../src/modules/chat/domain/constants/chat.constants.js";
import type { AiWorkflowRunner } from "../src/modules/chat/domain/ports/ai-workflow-runner.js";
import type { ApplicationLookup } from "../src/modules/chat/domain/ports/application-lookup.js";
import { SendChatMessageUseCase } from "../src/modules/chat/usecase/send-chat-message.usecase.js";
import { ERROR_CODE_BY_STATUS, ERROR_CODES } from "../src/shared/errors/error-codes.js";
import { errorMiddleware } from "../src/shared/middleware/error.middleware.js";
import { InMemoryConversationRepository, InMemoryMessageRepository } from "./helpers/chat-store.js";
import { request } from "./helpers/http.js";

/**
 * Milestone 37 — the chat request deadline.
 *
 * The deadline is injected (`deadlineMs`) everywhere below so the suite stays
 * deterministic and takes milliseconds; `CHAT_REQUEST_DEADLINE_MS` itself is
 * pinned separately. What is *not* faked is cancellation: every test that
 * claims an operation was cancelled proves it by observing the operation —
 * a fake OpenAI call that resolves only if its signal never fired, a real
 * `node:http` server that records whether its socket was cut mid-response.
 */

const aTool = () => ({
  toolId: "tool-1",
  applicationId: "app-1",
  toolName: "getOrders",
  description: "List orders",
  endpoint: "/orders",
  method: "GET" as const,
  parameters: [],
  keywords: ["orders"],
  category: "orders",
  createdAt: "2026-08-31T00:00:00.000Z"
});

/** Resolves after `ms`, or rejects the moment the caller's signal aborts. */
const cancellable = <T,>(ms: number, value: T, signal?: AbortSignal): Promise<T> =>
  new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => resolve(value), ms);

    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        // The shape the OpenAI SDK produces on abort: its own error type, not
        // the reason the caller passed to `AbortController.abort`.
        const error = new Error("Request was aborted.");
        error.name = "APIUserAbortError";
        reject(error);
      },
      { once: true }
    );
  });

const anApplicationLookup = (): ApplicationLookup => ({
  execute: async (_companyId, applicationId) => ({ integrationId: applicationId })
});

const aUseCase = (runner: AiWorkflowRunner, deadlineMs: number) => {
  const conversations = new InMemoryConversationRepository();
  const messages = new InMemoryMessageRepository();
  const useCase = new SendChatMessageUseCase(anApplicationLookup(), runner, conversations, messages, { deadlineMs });

  return { useCase, conversations, messages };
};

/* ------------------------------------------------------------------ *
 * The deadline value itself.
 * ------------------------------------------------------------------ */

test("the deadline is 60 seconds and leaves room for a healthy turn's OpenAI budget", () => {
  assert.equal(CHAT_REQUEST_DEADLINE_MS, 60_000);
  assert.ok(
    CHAT_REQUEST_DEADLINE_MS > OPENAI_REQUEST_TIMEOUT_MS,
    "a deadline inside one OpenAI attempt would kill every slow turn at the same node"
  );
  assert.ok(
    CHAT_REQUEST_DEADLINE_MS > TOOL_EXECUTION_TIMEOUT_MS * (1 + MAX_TOOL_EXECUTION_RETRIES),
    "the deadline must not be able to expire purely because tool execution used its full Chapter 8 budget"
  );
});

test("504 is in the frozen status table and maps to GATEWAY_TIMEOUT", () => {
  assert.equal(ERROR_CODE_BY_STATUS[504], ERROR_CODES.GATEWAY_TIMEOUT);
  assert.equal(ERROR_CODES.GATEWAY_TIMEOUT, "GATEWAY_TIMEOUT");
});

/* ------------------------------------------------------------------ *
 * A turn past the deadline: cancelled, FAILED, 504.
 * ------------------------------------------------------------------ */

test("a chat turn past the deadline is cancelled and the workflow sees an aborted signal", async () => {
  let observed: AbortSignal | undefined;
  let workflowSettled: "cancelled" | "completed" | "pending" = "pending";

  const runner: AiWorkflowRunner = {
    execute: async (input: AiWorkflowInput) => {
      observed = input.signal;

      try {
        // Far longer than the deadline: only cancellation can end this.
        return await cancellable(5_000, {} as GraphState, input.signal);
      } catch (error) {
        workflowSettled = "cancelled";
        throw error;
      }
    }
  };

  const { useCase, messages } = aUseCase(runner, 40);

  await assert.rejects(async () => useCase.execute({ message: "hi", companyId: "c1", applicationId: "app-1", userId: "u1" }));

  assert.ok(observed instanceof AbortSignal, "the workflow must receive the turn's signal");
  assert.equal(observed.aborted, true, "the deadline must abort it, not merely stop waiting on it");
  assert.equal(workflowSettled, "cancelled", "the in-flight work must actually be cancelled");
  assert.equal(messages.all().length, 2, "the user message and a FAILED AI message");
});

test("the timeout is a 504 GATEWAY_TIMEOUT carrying no internal detail", async () => {
  const runner: AiWorkflowRunner = {
    execute: async (input) => cancellable(5_000, {} as GraphState, input.signal)
  };
  const { useCase } = aUseCase(runner, 40);

  await assert.rejects(
    async () => useCase.execute({ message: "hi", companyId: "c1", applicationId: "app-1", userId: "u1" }),
    (error: unknown) => {
      const appError = error as { statusCode: number; code: string; message: string };

      assert.equal(appError.statusCode, 504);
      assert.equal(appError.code, ERROR_CODES.GATEWAY_TIMEOUT);
      assert.doesNotMatch(appError.message, /abort|signal|OpenAI|node|retry/i, "no internal detail reaches the client");

      return true;
    }
  );
});

test("the AI message is persisted as FAILED and the conversation is touched before the error is thrown", async () => {
  const runner: AiWorkflowRunner = {
    execute: async (input) => cancellable(5_000, {} as GraphState, input.signal)
  };
  const { useCase, conversations, messages } = aUseCase(runner, 40);

  await assert.rejects(async () => useCase.execute({ message: "hi", companyId: "c1", applicationId: "app-1", userId: "u1" }));

  const aiMessage = messages.all().find((message) => message.senderType === "AI");

  assert.ok(aiMessage, "a timed-out turn must not leave a user message with nothing after it");
  assert.equal(aiMessage.status, "FAILED");
  assert.equal(aiMessage.content, AI_MESSAGE_FAILURE_CONTENT);
  assert.equal(aiMessage.metadata.failed, true);
  const conversation = conversations.all()[0];

  assert.ok(conversation);
  assert.equal(
    conversation.lastMessageAt,
    aiMessage.createdAt,
    "Milestone 35's narrow write still runs on the timeout path, before the error is thrown"
  );
});

/* ------------------------------------------------------------------ *
 * Cancellation actually reaches the leaves.
 * ------------------------------------------------------------------ */

test("an expired deadline cancels the in-flight OpenAI call inside the LangGraph node", async () => {
  let intentCancelled = false;

  const languageModel: AiLanguageModel = {
    analyzeIntent: async (_input, options) => {
      try {
        return await cancellable(5_000, "NO_TOOL" as const, options?.signal);
      } catch (error) {
        intentCancelled = true;
        throw error;
      }
    },
    selectTool: async () => null,
    extractParameters: async () => ({}),
    generateResponse: async () => "unreachable"
  };
  const toolSearch: ToolSearchPort = { execute: async () => [] };
  const toolExecution: ToolExecutionPort = {
    execute: async () => ({ success: false, statusCode: null, message: "unused", attempts: 0 })
  };

  const workflow = new LangGraphAiWorkflow(languageModel, toolSearch, toolExecution);
  const controller = new AbortController();

  setTimeout(() => controller.abort(new Error("deadline")), 40).unref();

  await assert.rejects(
    async () =>
      workflow.run({
        userMessage: "hi",
        conversationId: "c",
        companyId: "c1",
        applicationId: "app-1",
        userId: "u1",
        conversationContext: [],
        signal: controller.signal
      }),
    "a cancelled turn must reject, not resolve with the fallback response"
  );

  assert.equal(intentCancelled, true, "the signal must reach the OpenAI call, not stop at the node boundary");
});

test("a cancelled node does not degrade into a successful fallback response", async () => {
  // The node catches every failure and returns FALLBACK_RESPONSE_MESSAGE so the
  // user still gets an answer. A cancellation must be the one exception, or a
  // timed-out turn would be stored COMPLETED and answered 200.
  const languageModel: AiLanguageModel = {
    analyzeIntent: async (_input, options) => cancellable(5_000, "NO_TOOL" as const, options?.signal),
    selectTool: async () => null,
    extractParameters: async () => ({}),
    generateResponse: async () => "unreachable"
  };

  const workflow = new LangGraphAiWorkflow(
    languageModel,
    { execute: async () => [] },
    { execute: async () => ({ success: false, statusCode: null, message: "unused", attempts: 0 }) }
  );
  const controller = new AbortController();

  setTimeout(() => controller.abort(new Error("deadline")), 40).unref();

  const outcome = await workflow
    .run({
      userMessage: "hi",
      conversationId: "c",
      companyId: "c1",
      applicationId: "app-1",
      userId: "u1",
      conversationContext: [],
      signal: controller.signal
    })
    .then((state) => `resolved:${state.finalResponse ?? "null"}`)
    .catch(() => "rejected");

  assert.equal(outcome, "rejected");
});

test("an expired deadline cuts the in-flight outbound tool request", async () => {
  // A real server that starts a response and then stalls, so "cancelled" means
  // the socket was actually closed rather than the promise merely abandoned.
  let socketClosedEarly = false;
  const server: Server = createServer((_request, response) => {
    response.writeHead(200, { "content-type": "application/json" });
    response.write('{"partial":');
    response.on("close", () => {
      if (!response.writableEnded) {
        socketClosedEarly = true;
      }
    });
  });

  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  const port = (server.address() as { port: number }).port;
  const controller = new AbortController();

  // A loopback transport, because Milestone 31's policy forbids plaintext
  // loopback through the guarded client — the same seam the M31/M33 suites use.
  const requester = async (input: SafeHttpsRequest): Promise<SafeHttpsResponse> =>
    new Promise((resolve, reject) => {
      const outbound = httpRequest({ host: "127.0.0.1", port, method: input.method, path: "/orders" }, (response) => {
        let body = "";

        response.on("data", (chunk) => (body += String(chunk)));
        response.on("end", () => resolve({ status: response.statusCode ?? 0, contentType: "application/json", body }));
      });

      // The same rule `safeHttpsRequest` follows: settle with ABORTED, then
      // destroy, so the socket is genuinely cut rather than left to the GC.
      const onAbort = (): void => {
        reject(new OutboundRequestError("ABORTED"));
        outbound.destroy();
      };

      input.signal?.addEventListener("abort", onAbort, { once: true });
      outbound.on("error", () => reject(new OutboundRequestError("UNREACHABLE")));
      outbound.end();
    });

  const target: ToolExecutionTarget = { baseApiUrl: "https://app.example.com", authenticationType: "NONE", credentials: null };

  setTimeout(() => controller.abort(new Error("deadline")), 60).unref();

  const result = await new HttpToolExecutor(requester).execute(
    { tool: aTool(), parameters: {}, target },
    { signal: controller.signal }
  );

  await new Promise((resolve) => setTimeout(resolve, 30));
  server.close();

  assert.equal(result.success, false);
  assert.equal(result.attempts, 1, "a cancelled request must not be retried: the deadline has already expired");
  assert.equal(socketClosedEarly, true, "the socket must be cut, not merely the promise abandoned");
});

test("a cancelled outbound request is classified non-retryable and says nothing about the target", () => {
  assert.equal(isNonRetryableOutboundFailure(new OutboundRequestError("ABORTED")), true);
  assert.equal(outboundFailureMessage("ABORTED"), "The request was cancelled before it completed.");
  assert.doesNotMatch(outboundFailureMessage("ABORTED"), /timeout|deadline|refused|address/i);
});

/* ------------------------------------------------------------------ *
 * Nothing else changes.
 * ------------------------------------------------------------------ */

test("a normal chat turn is unchanged: no abort, 200, COMPLETED", async () => {
  let sawAbort = false;
  const runner: AiWorkflowRunner = {
    execute: async (input) => {
      input.signal?.addEventListener("abort", () => (sawAbort = true));

      return {
        userMessage: "hi",
        conversationId: "c",
        companyId: "c1",
        applicationId: "app-1",
        userId: "u1",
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
      } satisfies GraphState;
    }
  };

  const { useCase, messages } = aUseCase(runner, 5_000);
  const result = await useCase.execute({ message: "hi", companyId: "c1", applicationId: "app-1", userId: "u1" });

  assert.equal(result.message, "Here is your answer.");
  assert.equal(messages.all().find((message) => message.senderType === "AI")?.status, "COMPLETED");

  // The timer must be cleared on the success path too, or a fast turn would
  // hold its controller for the rest of the minute.
  await new Promise((resolve) => setTimeout(resolve, 60));
  assert.equal(sawAbort, false, "a completed turn must never fire its deadline");
});

test("the M33 OpenAI budget and the M31/Chapter 8 tool retry bound are untouched", () => {
  assert.equal(OPENAI_REQUEST_TIMEOUT_MS, 30_000, "the deadline must not reshape the per-attempt OpenAI timeout");
  assert.equal(OPENAI_MAX_RETRIES, 2, "nor the OpenAI retry budget");
  assert.equal(TOOL_EXECUTION_TIMEOUT_MS, 10_000);
  assert.equal(MAX_TOOL_EXECUTION_RETRIES, 2);
});

test("an uncancelled tool execution still spends its full Chapter 8 retry budget", async () => {
  let attempts = 0;
  const requester = async (): Promise<SafeHttpsResponse> => {
    attempts += 1;

    return { status: 503, contentType: "application/json", body: "{}" };
  };
  const target: ToolExecutionTarget = { baseApiUrl: "https://app.example.com", authenticationType: "NONE", credentials: null };

  // No options argument at all — the pre-Milestone-37 call shape.
  const result = await new HttpToolExecutor(requester).execute({ tool: aTool(), parameters: {}, target });

  assert.equal(attempts, 1 + MAX_TOOL_EXECUTION_RETRIES, "retries must be unchanged when no deadline is passed");
  assert.equal(result.attempts, 1 + MAX_TOOL_EXECUTION_RETRIES);
});

/* ------------------------------------------------------------------ *
 * End to end over HTTP.
 * ------------------------------------------------------------------ */

test("the client receives 504 GATEWAY_TIMEOUT in the frozen Chapter 9 envelope", async () => {
  const runner: AiWorkflowRunner = {
    execute: async (input) => cancellable(5_000, {} as GraphState, input.signal)
  };
  const { useCase } = aUseCase(runner, 40);

  const app = express();

  app.use(express.json());
  app.use((request, _response, next) => {
    request.user = { userId: "u1", companyId: "c1", role: "ADMIN" };
    request.validated = { params: { applicationId: "app-1" }, body: { message: "hi" } } as never;
    next();
  });
  app.post("/api/chat/applications/:applicationId/messages", sendChatMessageController(useCase));
  app.use(errorMiddleware);

  const response = await request(app, "/api/chat/applications/app-1/messages", { method: "POST", body: { message: "hi" } });

  assert.equal(response.status, 504);
  assert.equal(response.json.success, false);
  assert.equal(response.json.error.code, ERROR_CODES.GATEWAY_TIMEOUT);
  assert.equal(response.json.error.fields, undefined, "a timeout has no field errors");
});

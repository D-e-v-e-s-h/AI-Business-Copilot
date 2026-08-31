import { Annotation, END, START, StateGraph } from "@langchain/langgraph";

import { FALLBACK_RESPONSE_MESSAGE, MAX_RESPONSE_RETRIES } from "../../modules/ai/graph/domain/constants/workflow.constants.js";
import type { AiLanguageModel, ToolCandidateSummary } from "../../modules/ai/graph/domain/ports/language-model.js";
import type { AiWorkflowInput, AiWorkflowPort } from "../../modules/ai/graph/domain/ports/ai-workflow.js";
import type { ToolExecutionPort } from "../../modules/ai/graph/domain/ports/tool-execution.js";
import type { ToolSearchPort } from "../../modules/ai/graph/domain/ports/tool-search.js";
import { isFinalResponseValid } from "../../modules/ai/graph/domain/services/response-validator.service.js";
import type {
  ConversationContextMessage,
  GraphError,
  GraphState,
  IntentType
} from "../../modules/ai/graph/domain/types/graph-state.js";
import type { Tool } from "../../modules/ai/tools/domain/entities/tool.entity.js";
import { findMissingRequiredParameters } from "../../modules/ai/tools/domain/services/required-parameter.service.js";

const errorMessage = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/**
 * Internal LangGraph state schema. Superset of the public GraphState contract
 * — `toolCandidates` is scratch space for the tool-search -> tool-selection
 * handoff and is never exposed by `run()`.
 */
const WorkflowAnnotation = Annotation.Root({
  userMessage: Annotation<string>,
  conversationId: Annotation<string>,
  companyId: Annotation<string>,
  applicationId: Annotation<string>,
  userId: Annotation<string>,

  /**
   * Read-only for the graph: loaded by the Chat use case before the workflow
   * starts and never written by a node — Chapter 8 keeps conversation
   * persistence in the Chat service, not in LangGraph.
   */
  conversationContext: Annotation<ConversationContextMessage[]>({ reducer: (_left, right) => right, default: () => [] }),

  intent: Annotation<IntentType | null>({ reducer: (_left, right) => right, default: () => null }),
  toolCandidates: Annotation<Tool[]>({ reducer: (_left, right) => right, default: () => [] }),
  selectedTools: Annotation<Tool[]>({ reducer: (_left, right) => right, default: () => [] }),

  toolParameters: Annotation<Record<string, unknown>>({ reducer: (_left, right) => right, default: () => ({}) }),
  missingParameters: Annotation<string[]>({ reducer: (_left, right) => right, default: () => [] }),

  toolResults: Annotation<unknown>({ reducer: (_left, right) => right, default: () => null }),
  toolExecutionFailed: Annotation<boolean>({ reducer: (_left, right) => right, default: () => false }),

  finalResponse: Annotation<string | null>({ reducer: (_left, right) => right, default: () => null }),

  retryCount: Annotation<number>({ reducer: (_left, right) => right, default: () => 0 }),
  errors: Annotation<GraphError[]>({ reducer: (left, right) => left.concat(right), default: () => [] })
});

type InternalState = typeof WorkflowAnnotation.State;

/** A node upstream already produced a terminal fallback response — stop routing further. */
const hasEarlyExit = (state: InternalState): boolean => state.finalResponse !== null;

/**
 * What LangGraph hands a node as its second argument — Milestone 37.
 *
 * Only `signal` is read. Declared locally and structurally rather than importing
 * `RunnableConfig` from `@langchain/core`, so the shape this file depends on is
 * the one it actually uses and a LangChain type change cannot silently widen it.
 *
 * The signal arrives per *invocation*, which is why it travels this way rather
 * than through the graph's state or a closure: `buildGraph` runs once in the
 * constructor, while a deadline belongs to one chat turn.
 */
type NodeConfig = { signal?: AbortSignal };

/**
 * Milestone 37. LangGraph checks the signal between nodes on its own, which
 * bounds the graph but not a call already in flight — a node sitting in a
 * 30-second OpenAI attempt would still run to completion, and with the Chapter 8
 * retry budget that is up to ~91 seconds past the deadline. Forwarding it into
 * the leaf call is what makes the deadline mean what it says.
 */
const cancellation = (config?: NodeConfig): { signal?: AbortSignal } | undefined =>
  config?.signal ? { signal: config.signal } : undefined;

/**
 * Milestone 37 — the one thing every node's `catch` must not do.
 *
 * Each node deliberately turns a failure into the terminal fallback response so
 * the user still gets an answer. A cancellation is not a failure to answer: it
 * is the turn being over. Swallowed into a fallback it would produce a
 * *successful* 200 carrying "I'm sorry, I wasn't able to..." for a turn that
 * actually hit its deadline — the AI message would be stored COMPLETED, and the
 * client would never learn it timed out.
 *
 * Keyed on the signal rather than on the error's type, because the abort
 * surfaces differently at each leaf: the OpenAI SDK raises its own
 * `APIUserAbortError`, LangGraph rethrows whatever reason it was given, and a
 * cancelled outbound request produces an `OutboundRequestError`.
 */
const rethrowIfCancelled = (error: unknown, config?: NodeConfig): void => {
  if (config?.signal?.aborted) {
    throw error;
  }
};

const buildGraph = (languageModel: AiLanguageModel, toolSearch: ToolSearchPort, toolExecution: ToolExecutionPort) => {
  const intentAnalysisNode = async (state: InternalState, config?: NodeConfig): Promise<Partial<InternalState>> => {
    try {
      const intent = await languageModel.analyzeIntent({ userMessage: state.userMessage }, cancellation(config));

      return { intent };
    } catch (error) {
      rethrowIfCancelled(error, config);

      return {
        finalResponse: FALLBACK_RESPONSE_MESSAGE,
        errors: [{ step: "intentAnalysis", message: errorMessage(error) }]
      };
    }
  };

  /**
   * The Excalidraw "Hybrid Tool Search" node — Milestone 24.
   *
   * One call, not two. Milestone 10's implementation searched for the user's
   * whole message as a substring and, when that failed (which it almost always
   * did), issued a second call for the application's *entire* tool set so
   * OpenAI Tool Selection still had candidates. Ranking and the top-K cap now
   * live behind the port, so the fallback is unnecessary: the search always
   * returns a bounded, best-first candidate list, whether it ranked by keywords
   * alone or by keywords fused with vector similarity.
   */
  const toolSearchNode = async (state: InternalState, config?: NodeConfig): Promise<Partial<InternalState>> => {
    try {
      const query = state.userMessage.trim();
      const candidates = await toolSearch.execute(state.applicationId, query ? { query } : {}, cancellation(config));

      return { toolCandidates: candidates };
    } catch (error) {
      rethrowIfCancelled(error, config);

      return {
        finalResponse: FALLBACK_RESPONSE_MESSAGE,
        errors: [{ step: "toolSearch", message: errorMessage(error) }]
      };
    }
  };

  const toolSelectionNode = async (state: InternalState, config?: NodeConfig): Promise<Partial<InternalState>> => {
    try {
      const candidates: ToolCandidateSummary[] = state.toolCandidates.map((tool) => ({
        toolId: tool.toolId,
        toolName: tool.toolName,
        description: tool.description,
        keywords: tool.keywords
      }));

      const selectedToolId = await languageModel.selectTool(
        { userMessage: state.userMessage, candidates },
        cancellation(config)
      );
      const selectedTool = selectedToolId ? (state.toolCandidates.find((tool) => tool.toolId === selectedToolId) ?? null) : null;

      return { selectedTools: selectedTool ? [selectedTool] : [] };
    } catch (error) {
      rethrowIfCancelled(error, config);

      return {
        finalResponse: FALLBACK_RESPONSE_MESSAGE,
        errors: [{ step: "toolSelection", message: errorMessage(error) }]
      };
    }
  };

  const parameterExtractionNode = async (state: InternalState, config?: NodeConfig): Promise<Partial<InternalState>> => {
    const tool = state.selectedTools[0];

    if (!tool) {
      return {};
    }

    try {
      const toolParameters = await languageModel.extractParameters(
        { userMessage: state.userMessage, parameters: tool.parameters },
        cancellation(config)
      );

      return { toolParameters };
    } catch (error) {
      rethrowIfCancelled(error, config);

      return {
        finalResponse: FALLBACK_RESPONSE_MESSAGE,
        errors: [{ step: "parameterExtraction", message: errorMessage(error) }]
      };
    }
  };

  /** Pure — Chapter 8: "The AI must not guess missing business-critical parameters." */
  const parameterValidationNode = (state: InternalState): Partial<InternalState> => {
    const tool = state.selectedTools[0];

    if (!tool) {
      return {};
    }

    return { missingParameters: findMissingRequiredParameters(tool.parameters, state.toolParameters) };
  };

  /**
   * The Excalidraw "API Client -> Main Application API -> Error Handling"
   * branch, reached only once required parameters are present. Chapter 8's
   * error policy (stop on 400/401/403/404, bounded retry on
   * 429/500/502/503/504) lives inside the executor; a failure here is recorded
   * and handed to response generation rather than aborting the graph, so the
   * user still gets an answer.
   */
  const toolExecutionNode = async (state: InternalState, config?: NodeConfig): Promise<Partial<InternalState>> => {
    const tool = state.selectedTools[0];

    if (!tool) {
      return {};
    }

    try {
      const result = await toolExecution.execute(
        {
          companyId: state.companyId,
          applicationId: state.applicationId,
          toolId: tool.toolId,
          parameters: state.toolParameters
        },
        cancellation(config)
      );

      return result.success
        ? { toolResults: result.data, toolExecutionFailed: false }
        : {
            toolResults: null,
            toolExecutionFailed: true,
            errors: [{ step: "toolExecution", message: result.message }]
          };
    } catch (error) {
      rethrowIfCancelled(error, config);

      return {
        toolResults: null,
        toolExecutionFailed: true,
        errors: [{ step: "toolExecution", message: errorMessage(error) }]
      };
    }
  };

  const responseGenerationNode = async (state: InternalState, config?: NodeConfig): Promise<Partial<InternalState>> => {
    try {
      const finalResponse = await languageModel.generateResponse(
        {
          userMessage: state.userMessage,
          conversationContext: state.conversationContext,
          intent: state.intent ?? "NO_TOOL",
          selectedTool: state.selectedTools[0] ?? null,
          toolParameters: state.toolParameters,
          missingParameters: state.missingParameters,
          toolResults: state.toolResults,
          toolExecutionFailed: state.toolExecutionFailed
        },
        cancellation(config)
      );

      return { finalResponse };
    } catch (error) {
      rethrowIfCancelled(error, config);

      return {
        finalResponse: FALLBACK_RESPONSE_MESSAGE,
        errors: [{ step: "responseGeneration", message: errorMessage(error) }]
      };
    }
  };

  /** Pure — Chapter 8: "Do not use another LLM call merely for this lightweight validation." */
  const incrementRetryNode = (state: InternalState): Partial<InternalState> => ({
    retryCount: state.retryCount + 1,
    errors: [{ step: "responseValidation", message: "Generated response failed validation; retrying." }]
  });

  const fallbackResponseNode = (): Partial<InternalState> => ({
    finalResponse: FALLBACK_RESPONSE_MESSAGE,
    errors: [{ step: "responseValidation", message: "Generated response failed validation after max retries." }]
  });

  const intentRouter = (state: InternalState): "end" | "toolSearch" | "respond" => {
    if (hasEarlyExit(state)) return "end";

    return state.intent === "SINGLE_TOOL" ? "toolSearch" : "respond";
  };

  const toolSearchRouter = (state: InternalState): "end" | "select" | "respond" => {
    if (hasEarlyExit(state)) return "end";

    return state.toolCandidates.length > 0 ? "select" : "respond";
  };

  const toolSelectionRouter = (state: InternalState): "end" | "extract" | "respond" => {
    if (hasEarlyExit(state)) return "end";

    return state.selectedTools.length > 0 ? "extract" : "respond";
  };

  const extractionRouter = (state: InternalState): "end" | "validate" => (hasEarlyExit(state) ? "end" : "validate");

  /**
   * Excalidraw "Parameter Validation -> Missing | Valid": missing required
   * parameters go straight to Ask User (response generation) and the tool is
   * never executed — Chapter 8: "The AI must not guess missing
   * business-critical parameters."
   */
  const validationRouter = (state: InternalState): "execute" | "respond" =>
    state.selectedTools.length > 0 && state.missingParameters.length === 0 ? "execute" : "respond";

  /** No infinite loops (Chapter 8 rule): bounded by MAX_RESPONSE_RETRIES. */
  const responseRouter = (state: InternalState): "end" | "retry" | "giveUp" => {
    if (isFinalResponseValid(state.finalResponse, state.selectedTools)) return "end";

    return state.retryCount < MAX_RESPONSE_RETRIES ? "retry" : "giveUp";
  };

  return new StateGraph(WorkflowAnnotation)
    .addNode("intentAnalysis", intentAnalysisNode)
    .addNode("toolSearch", toolSearchNode)
    .addNode("toolSelection", toolSelectionNode)
    .addNode("parameterExtraction", parameterExtractionNode)
    .addNode("parameterValidation", parameterValidationNode)
    .addNode("toolExecution", toolExecutionNode)
    .addNode("responseGeneration", responseGenerationNode)
    .addNode("incrementRetry", incrementRetryNode)
    .addNode("fallbackResponse", fallbackResponseNode)
    .addEdge(START, "intentAnalysis")
    .addConditionalEdges("intentAnalysis", intentRouter, { end: END, toolSearch: "toolSearch", respond: "responseGeneration" })
    .addConditionalEdges("toolSearch", toolSearchRouter, { end: END, select: "toolSelection", respond: "responseGeneration" })
    .addConditionalEdges("toolSelection", toolSelectionRouter, { end: END, extract: "parameterExtraction", respond: "responseGeneration" })
    .addConditionalEdges("parameterExtraction", extractionRouter, { end: END, validate: "parameterValidation" })
    .addConditionalEdges("parameterValidation", validationRouter, { execute: "toolExecution", respond: "responseGeneration" })
    .addEdge("toolExecution", "responseGeneration")
    .addConditionalEdges("responseGeneration", responseRouter, { end: END, retry: "incrementRetry", giveUp: "fallbackResponse" })
    .addEdge("incrementRetry", "responseGeneration")
    .addEdge("fallbackResponse", END)
    .compile();
};

type CompiledWorkflowGraph = ReturnType<typeof buildGraph>;

/**
 * Implements AiWorkflowPort using the real `@langchain/langgraph` engine —
 * kept entirely in infrastructure per Chapter 10 (use cases must not directly
 * depend on LangGraph).
 */
export class LangGraphAiWorkflow implements AiWorkflowPort {
  private readonly compiledGraph: CompiledWorkflowGraph;

  public constructor(languageModel: AiLanguageModel, toolSearch: ToolSearchPort, toolExecution: ToolExecutionPort) {
    this.compiledGraph = buildGraph(languageModel, toolSearch, toolExecution);
  }

  public async run(input: AiWorkflowInput): Promise<GraphState> {
    const initialState: InternalState = {
      userMessage: input.userMessage,
      conversationId: input.conversationId,
      companyId: input.companyId,
      applicationId: input.applicationId,
      userId: input.userId,
      conversationContext: input.conversationContext,
      intent: null,
      toolCandidates: [],
      selectedTools: [],
      toolParameters: {},
      missingParameters: [],
      toolResults: null,
      toolExecutionFailed: false,
      finalResponse: null,
      retryCount: 0,
      errors: []
    };

    // Milestone 37. LangGraph honours `signal` between nodes; each node also
    // forwards it to the OpenAI or outbound call it is waiting on, so an expired
    // deadline cancels the work rather than merely abandoning the promise.
    const result = await this.compiledGraph.invoke(
      initialState,
      input.signal ? { signal: input.signal } : undefined
    );

    return {
      userMessage: result.userMessage,
      conversationId: result.conversationId,
      companyId: result.companyId,
      applicationId: result.applicationId,
      userId: result.userId,
      conversationContext: result.conversationContext,
      intent: result.intent,
      selectedTools: result.selectedTools,
      toolParameters: result.toolParameters,
      missingParameters: result.missingParameters,
      toolResults: result.toolResults,
      toolExecutionFailed: result.toolExecutionFailed,
      finalResponse: result.finalResponse,
      retryCount: result.retryCount,
      errors: result.errors
    };
  }
}

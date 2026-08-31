import type {
  AiLanguageModel,
  IntentAnalysisResult,
  ParameterExtractionInput,
  ResponseGenerationInput,
  ToolCandidateSummary
} from "../../modules/ai/graph/domain/ports/language-model.js";
import { boundPromptPayload } from "./prompt-payload.js";

import type { CancellationOptions } from "../../shared/types/cancellation.js";

export type ChatCompletionMessage = { role: "system" | "user"; content: string };

/**
 * Milestone 37. `undefined` rather than `{ signal: undefined }` when there is no
 * deadline, so a caller without one passes the SDK exactly what it passed
 * before this milestone and no code path changes shape.
 */
const toRequestOptions = (options?: CancellationOptions): { signal?: AbortSignal } | undefined =>
  options?.signal ? { signal: options.signal } : undefined;

/**
 * Narrow structural interface over the `openai` SDK's chat completions call —
 * mirrors the constructor-injected client pattern used for Firestore/Redis
 * infra repositories, so tests can inject a fake without importing `openai`
 * or config/env.ts.
 */
export interface ChatCompletionsClient {
  chat: {
    completions: {
      create(
        params: {
          model: string;
          messages: ChatCompletionMessage[];
          temperature?: number;
          response_format?: { type: "json_object" };
        },
        /**
         * The SDK's per-request options — Milestone 37. Only `signal` is used,
         * and only to cancel: the Milestone 33 `timeout` and `maxRetries` stay
         * on the client, so a chat deadline never reshapes the call budget. The
         * SDK does not retry after an abort, so a cancelled call stops at once
         * rather than spending the remainder of that budget.
         */
        options?: { signal?: AbortSignal }
      ): Promise<{ choices: Array<{ message: { content: string | null } }> }>;
    };
  };
}

const INTENT_ANALYSIS_SYSTEM_PROMPT =
  'You classify a user message sent to an AI business copilot. Respond with a single JSON object: {"intent": "NO_TOOL" | "SINGLE_TOOL"}. Use SINGLE_TOOL only when answering requires calling one specific business API action (looking up, creating, or updating specific business data). Use NO_TOOL for greetings, general questions, or anything answerable from conversation alone.';

const TOOL_SELECTION_SYSTEM_PROMPT =
  'Given a user message and a JSON list of candidate business API tools (toolId, toolName, description, keywords), pick the single best matching tool. Respond with a single JSON object: {"toolId": "<id>"} or {"toolId": null} if none of the candidates are appropriate for the request.';

const PARAMETER_EXTRACTION_SYSTEM_PROMPT =
  "Extract values for the given API parameters from the user message. Respond with a single JSON object mapping each parameter name to its extracted value. Omit a parameter entirely if its value cannot be confidently determined from the message. Do not guess or invent values.";

const RESPONSE_GENERATION_SYSTEM_PROMPT =
  "You are the AI Business Copilot, responding to a user in clear, human-friendly language. conversationContext holds earlier messages of this same conversation, oldest first — use it to resolve references such as \"that one\" or \"the same period\", but answer the current userMessage. If missingParameters is non-empty, ask the user specifically for those values instead of guessing or claiming an action was completed. If toolExecutionFailed is true, tell the user their request could not be completed right now and suggest trying again, without inventing data. Base any business facts you state only on toolResults; never invent values it does not contain. If toolResultsTruncated is true, toolResults holds only part of what the tool returned: say plainly that the data is incomplete, and do not state a total, count, maximum, minimum, or any \"all\"/\"none\"/\"only\" claim as though it covered the whole set. Never mention internal tool identifiers, API endpoints, credentials, or other system implementation details.";

const requestJson = async (
  client: ChatCompletionsClient,
  model: string,
  systemPrompt: string,
  userPayload: string,
  options?: CancellationOptions
): Promise<unknown> => {
  const completion = await client.chat.completions.create(
    {
      model,
      temperature: 0,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPayload }
      ]
    },
    toRequestOptions(options)
  );

  const content = completion.choices[0]?.message.content;

  if (!content) {
    throw new Error("OpenAI returned an empty response.");
  }

  try {
    return JSON.parse(content);
  } catch {
    throw new Error("OpenAI returned a response that was not valid JSON.");
  }
};

export class OpenAiLanguageModel implements AiLanguageModel {
  public constructor(
    private readonly client: ChatCompletionsClient,
    private readonly model: string
  ) {}

  public async analyzeIntent(
    input: { userMessage: string },
    options?: CancellationOptions
  ): Promise<IntentAnalysisResult> {
    const result = await requestJson(
      this.client,
      this.model,
      INTENT_ANALYSIS_SYSTEM_PROMPT,
      input.userMessage,
      options
    );

    if (result && typeof result === "object" && "intent" in result) {
      const { intent } = result as { intent: unknown };

      if (intent === "NO_TOOL" || intent === "SINGLE_TOOL") {
        return intent;
      }
    }

    throw new Error("OpenAI returned an unrecognized intent.");
  }

  public async selectTool(
    input: { userMessage: string; candidates: ToolCandidateSummary[] },
    options?: CancellationOptions
  ): Promise<string | null> {
    const result = await requestJson(
      this.client,
      this.model,
      TOOL_SELECTION_SYSTEM_PROMPT,
      JSON.stringify({ userMessage: input.userMessage, candidates: input.candidates }),
      options
    );

    if (result && typeof result === "object" && "toolId" in result) {
      const { toolId } = result as { toolId: unknown };

      if (toolId === null || typeof toolId === "string") {
        return toolId;
      }
    }

    throw new Error("OpenAI returned an unrecognized tool selection.");
  }

  public async extractParameters(
    input: ParameterExtractionInput,
    options?: CancellationOptions
  ): Promise<Record<string, unknown>> {
    const result = await requestJson(
      this.client,
      this.model,
      PARAMETER_EXTRACTION_SYSTEM_PROMPT,
      JSON.stringify({ userMessage: input.userMessage, parameters: input.parameters }),
      options
    );

    if (result && typeof result === "object" && !Array.isArray(result)) {
      return result as Record<string, unknown>;
    }

    throw new Error("OpenAI returned an unrecognized parameter extraction result.");
  }

  public async generateResponse(input: ResponseGenerationInput, options?: CancellationOptions): Promise<string> {
    // Milestone 33. The Main Application's response is the one unbounded input
    // to this prompt — the transport cap above it protects this process's
    // memory, not OpenAI's context window, and the two are far apart. Bounding
    // it here is also what makes `context_length_exceeded` unreachable: that
    // status is a 400, which the SDK does not retry, so before this bound an
    // oversized result quietly cost the user their whole turn.
    const toolResults = boundPromptPayload(input.toolResults);

    const completion = await this.client.chat.completions.create(
      {
        model: this.model,
        temperature: 0.3,
        messages: [
        { role: "system", content: RESPONSE_GENERATION_SYSTEM_PROMPT },
        {
          role: "user",
          content: JSON.stringify({
            userMessage: input.userMessage,
            conversationContext: input.conversationContext,
            intent: input.intent,
            selectedTool: input.selectedTool
              ? { toolName: input.selectedTool.toolName, description: input.selectedTool.description }
              : null,
            toolParameters: input.toolParameters,
            missingParameters: input.missingParameters,
            toolResults: toolResults.value,
            // Never truncate silently: a model that cannot tell a partial
            // result from a whole one will state totals over rows it was not
            // shown. The system prompt turns this flag into that instruction.
            toolResultsTruncated: toolResults.truncated,
            ...(toolResults.truncated ? { toolResultsOmittedItems: toolResults.omittedItems } : {}),
            toolExecutionFailed: input.toolExecutionFailed
          })
        }
      ]
      },
      toRequestOptions(options)
    );

    const content = completion.choices[0]?.message.content;

    if (!content || !content.trim()) {
      throw new Error("OpenAI returned an empty response.");
    }

    return content.trim();
  }
}

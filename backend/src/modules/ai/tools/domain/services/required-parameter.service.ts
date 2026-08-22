import type { OpenApiParameter } from "../entities/tool.entity.js";

const isMissing = (value: unknown): boolean => value === undefined || value === null || value === "";

/**
 * Chapter 8 rule: "The AI must not guess missing business-critical
 * parameters." Pure check — no LLM call — of which required parameters were
 * not extracted from the user's message.
 *
 * Lives in the Tool Registry module because it reasons purely over a tool's
 * own `OpenApiParameter` metadata: both the LangGraph Parameter Validation
 * node and the Tool Security check inside `ExecuteToolUseCase` depend on it.
 */
export const findMissingRequiredParameters = (
  parameters: readonly OpenApiParameter[],
  extracted: Readonly<Record<string, unknown>>
): string[] =>
  parameters.filter((parameter) => parameter.required && isMissing(extracted[parameter.name])).map((parameter) => parameter.name);

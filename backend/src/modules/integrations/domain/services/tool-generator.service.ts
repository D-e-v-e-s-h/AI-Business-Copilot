import { randomUUID } from "node:crypto";

import type { GeneratedTool } from "../entities/generated-tool.entity.js";
import type { OpenApiOperation } from "./openapi-document.service.js";

const STOPWORDS = new Set(["the", "a", "an", "of", "to", "and", "or", "for", "by", "in", "on", "with"]);

const MAX_KEYWORDS = 15;

const wordsFrom = (text: string): string[] =>
  text
    // Split camelCase/PascalCase boundaries (e.g. "getLowStock" -> "get Low Stock").
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .split(/[^a-zA-Z0-9]+/)
    .map((word) => word.toLowerCase())
    .filter((word) => word.length > 1 && !STOPWORDS.has(word));

const buildKeywords = (toolName: string, description: string): string[] => {
  const keywords = new Set<string>([...wordsFrom(toolName), ...wordsFrom(description)]);

  return [...keywords].slice(0, MAX_KEYWORDS);
};

/**
 * Builds a LangGraph-compatible tool from an extracted OpenAPI operation. Tool
 * search/selection and execution are later-milestone work — this only produces
 * the tool metadata to be cached.
 */
export const buildTool = (operation: OpenApiOperation, applicationId: string): GeneratedTool => ({
  toolId: randomUUID(),
  toolName: operation.operationId,
  description: operation.summary,
  endpoint: operation.path,
  method: operation.method,
  parameters: operation.parameters,
  keywords: buildKeywords(operation.operationId, operation.summary),
  applicationId
});

export const buildTools = (operations: readonly OpenApiOperation[], applicationId: string): GeneratedTool[] =>
  operations.map((operation) => buildTool(operation, applicationId));

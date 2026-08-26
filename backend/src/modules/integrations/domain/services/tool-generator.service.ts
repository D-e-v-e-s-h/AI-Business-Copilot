import { createHash } from "node:crypto";

import type { GeneratedTool } from "../entities/generated-tool.entity.js";
import type { OpenApiOperation } from "./openapi-document.service.js";

const STOPWORDS = new Set(["the", "a", "an", "of", "to", "and", "or", "for", "by", "in", "on", "with"]);

const MAX_KEYWORDS = 15;

/**
 * The tokenizer that produces a tool's `keywords`.
 *
 * Exported since Milestone 24 because Hybrid Tool Search's keyword half must
 * tokenize the *user's message* with the very same rules — same camelCase
 * splitting, same stopwords, same minimum length. A query tokenized differently
 * from the index it queries silently loses matches, so there is deliberately
 * one implementation rather than two that look alike.
 */
export const tokenizeToolText = (text: string): string[] =>
  text
    // Split camelCase/PascalCase boundaries (e.g. "getLowStock" -> "get Low Stock").
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .split(/[^a-zA-Z0-9]+/)
    .map((word) => word.toLowerCase())
    .filter((word) => word.length > 1 && !STOPWORDS.has(word));

const wordsFrom = tokenizeToolText;

const buildKeywords = (toolName: string, description: string): string[] => {
  const keywords = new Set<string>([...wordsFrom(toolName), ...wordsFrom(description)]);

  return [...keywords].slice(0, MAX_KEYWORDS);
};

const TOOL_ID_PREFIX = "tool-";

/** 128 bits of SHA-256 — collision-free in practice for one application's operations. */
const TOOL_ID_HASH_LENGTH = 32;

/**
 * Canonical form of an OpenAPI path for identity purposes: surrounding
 * whitespace removed, duplicate slashes collapsed, exactly one leading slash
 * and no trailing slash. Path *template variable names* are deliberately NOT
 * normalized away — `/products/{id}` and `/products/{productId}` declare
 * different required parameters, so they are genuinely different tools.
 */
const normalizePath = (path: string): string => {
  const collapsed = path.trim().replace(/\/{2,}/g, "/");
  const withLeadingSlash = collapsed.startsWith("/") ? collapsed : `/${collapsed}`;

  return withLeadingSlash.length > 1 ? withLeadingSlash.replace(/\/+$/, "") : withLeadingSlash;
};

/**
 * Deterministic tool identity: the same application + HTTP method + path always
 * produces the same toolId, on every regeneration, on every machine.
 *
 * This is load-bearing rather than cosmetic. `report_settings.sectionToolMapping`
 * (Milestone 15) stores toolIds, and Milestone 18 regenerates the whole tool set
 * unattended whenever a customer's Swagger changes. With random ids, every such
 * regeneration would silently invalidate every report section mapping for that
 * application — the report would render "No data available" with nothing logged
 * and nothing for the owner to see. With a deterministic id, an operation that
 * still exists keeps its identity, so the mapping survives; only an operation
 * genuinely removed from the Swagger loses its tool, which is the correct and
 * visible outcome.
 *
 * The id is scoped by applicationId, so two applications exposing the same
 * endpoint never share a toolId and the Tool Registry's application-scoped
 * isolation is unaffected.
 */
export const computeToolId = (applicationId: string, method: string, path: string): string =>
  TOOL_ID_PREFIX +
  createHash("sha256")
    .update(`${applicationId}\n${method.trim().toUpperCase()}\n${normalizePath(path)}`)
    .digest("hex")
    .slice(0, TOOL_ID_HASH_LENGTH);

/**
 * Builds a LangGraph-compatible tool from an extracted OpenAPI operation. Tool
 * search/selection and execution are later-milestone work — this only produces
 * the tool metadata to be cached.
 */
export const buildTool = (operation: OpenApiOperation, applicationId: string): GeneratedTool => ({
  toolId: computeToolId(applicationId, operation.method, operation.path),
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

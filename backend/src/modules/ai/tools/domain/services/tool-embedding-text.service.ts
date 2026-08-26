import type { Tool } from "../entities/tool.entity.js";

/**
 * The canonical text that represents a tool to the embedding model.
 *
 * Exactly `toolName`, `description` and `keywords` — the same three fields
 * `ToolCandidateSummary` already hands OpenAI Tool Selection, so search ranks
 * on the same evidence the selector reasons over.
 *
 * `endpoint`, `method` and `parameters` are deliberately excluded. They are
 * machine identifiers rather than intent language, so they add noise to a
 * similarity score; and `endpoint` in particular describes the customer's
 * internal API surface, which the frozen Response Validation rule exists to
 * keep out of user-facing paths. There is no reason to send it to an embedding
 * endpoint either.
 *
 * Defined in one place so the text written at index time and the text a future
 * reader reconstructs can never disagree.
 */
export const buildToolEmbeddingText = (tool: Tool): string =>
  [tool.toolName, tool.description, tool.keywords.join(" ")]
    .map((part) => part.trim())
    .filter((part) => part.length > 0)
    .join("\n");

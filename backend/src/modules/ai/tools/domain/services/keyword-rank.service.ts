import { tokenizeToolText } from "../../../../integrations/domain/services/tool-generator.service.js";
import type { Tool } from "../entities/tool.entity.js";

/**
 * The keyword half of Hybrid Tool Search.
 *
 * Milestone 24 replaced the previous behaviour, which tested whether the user's
 * *entire message* was a substring of the tool's concatenated metadata. A
 * natural-language sentence is never a substring of a tool description, so that
 * test essentially always failed and the workflow fell back to handing OpenAI
 * Tool Selection the complete tool set — the cost this milestone exists to
 * remove.
 *
 * The replacement scores token overlap using `tokenizeToolText`, the same
 * tokenizer that *built* the tool's keywords in the first place: the query is
 * split on camelCase boundaries, lowercased, and stripped of stopwords and
 * one-character fragments exactly as the index was.
 *
 * A tool's token set is drawn from `toolName`, `description` and `keywords` —
 * the same three fields `buildToolEmbeddingText` uses, so the two halves of the
 * hybrid rank the same evidence.
 *
 * Scoring counts *distinct* matching query tokens rather than occurrences, so a
 * long description cannot outrank a precise match merely by repeating a word.
 * Tools matching nothing are omitted: RRF only needs each list to be ranked,
 * and a tool absent from this list can still rank through the vector list.
 *
 * Ordering is fully deterministic — score descending, then `toolId` ascending —
 * so an unchanged registry and an unchanged query always produce the same
 * candidate list.
 */
export const rankToolsByKeywordOverlap = (tools: readonly Tool[], query: string): string[] => {
  const queryTokens = new Set(tokenizeToolText(query));

  if (queryTokens.size === 0) {
    return [];
  }

  const scored = tools
    .map((tool) => ({ toolId: tool.toolId, score: countMatchingTokens(tool, queryTokens) }))
    .filter((entry) => entry.score > 0);

  scored.sort((left, right) => right.score - left.score || left.toolId.localeCompare(right.toolId));

  return scored.map((entry) => entry.toolId);
};

const countMatchingTokens = (tool: Tool, queryTokens: ReadonlySet<string>): number => {
  const toolTokens = new Set([
    ...tokenizeToolText(tool.toolName),
    ...tokenizeToolText(tool.description),
    ...tool.keywords.flatMap((keyword) => tokenizeToolText(keyword))
  ]);

  let matches = 0;

  for (const token of queryTokens) {
    if (toolTokens.has(token)) {
      matches += 1;
    }
  }

  return matches;
};

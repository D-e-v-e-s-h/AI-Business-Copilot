import type { Tool } from "../../../tools/domain/entities/tool.entity.js";

/**
 * Guards against the response describing internal tool/credential plumbing
 * instead of answering the user (e.g. a leaked bearer token, endpoint path,
 * or tool identifier).
 */
const LEAK_PATTERNS = [/bearer\s+\S+/i, /api[-_ ]?key\s*[:=]/i, /client[-_ ]?secret/i, /authorization\s*[:=]/i];

/**
 * Chapter 8 "Response Validation": lightweight programmatic checks (not
 * another LLM call) that the response is non-empty and does not expose
 * internal tool/API/system details. Full response-format/consistency checks
 * are out of scope without executed tool results to compare against.
 */
export const isFinalResponseValid = (finalResponse: string | null, selectedTools: readonly Tool[]): boolean => {
  if (!finalResponse || finalResponse.trim().length === 0) {
    return false;
  }

  if (LEAK_PATTERNS.some((pattern) => pattern.test(finalResponse))) {
    return false;
  }

  const lower = finalResponse.toLowerCase();

  return !selectedTools.some(
    (tool) => lower.includes(tool.toolId.toLowerCase()) || lower.includes(tool.endpoint.toLowerCase())
  );
};

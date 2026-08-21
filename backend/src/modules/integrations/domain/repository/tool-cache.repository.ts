import type { GeneratedTool } from "../entities/generated-tool.entity.js";

/**
 * Redis-backed cache of generated tools, keyed by integration. Per
 * PROJECT_CONTEXT.md Chapter 2, Redis (not Firestore) is the home for
 * generated tools — there is no separate permanent record of them, so
 * storage here must persist across server restarts (frozen rule: "Do not
 * regenerate tools simply because the server restarted").
 */
export interface ToolCacheRepository {
  storeTools(integrationId: string, tools: readonly GeneratedTool[]): Promise<void>;
  getTools(integrationId: string): Promise<GeneratedTool[] | null>;
}

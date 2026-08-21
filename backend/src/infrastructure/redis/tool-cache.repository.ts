import type { GeneratedTool } from "../../modules/integrations/domain/entities/generated-tool.entity.js";
import type { ToolCacheRepository } from "../../modules/integrations/domain/repository/tool-cache.repository.js";

const TOOLS_KEY_PREFIX = "tools:";

export interface ToolCacheRedisClient {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<unknown>;
}

/**
 * Stores generated tools as a JSON-serialized value in Redis (Chapter 2: Redis is
 * the cache for "generated tools"; there is no separate JSON file store in the
 * frozen stack). No TTL is set — tools must survive restarts and change only when
 * explicitly regenerated (frozen rule: do not regenerate tools merely because the
 * server restarted).
 */
export class RedisToolCacheRepository implements ToolCacheRepository {
  public constructor(private readonly redisClient: ToolCacheRedisClient) {}

  public async storeTools(integrationId: string, tools: readonly GeneratedTool[]): Promise<void> {
    await this.redisClient.set(this.key(integrationId), JSON.stringify(tools));
  }

  public async getTools(integrationId: string): Promise<GeneratedTool[] | null> {
    const raw = await this.redisClient.get(this.key(integrationId));

    return raw ? (JSON.parse(raw) as GeneratedTool[]) : null;
  }

  private key(integrationId: string): string {
    return `${TOOLS_KEY_PREFIX}${integrationId}`;
  }
}

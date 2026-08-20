import type { PermissionRepository } from "../../modules/ai-permissions/domain/repository/permission.repository.js";

const DEFAULT_TTL_SECONDS = 300;

export interface PermissionCacheClient {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, mode: "EX", ttlSeconds: number): Promise<unknown>;
}

const cacheKey = (companyId: string, role: string): string => `permissions:${companyId}:${role}`;

/**
 * Cache-aside decorator around a PermissionRepository. Redis is a cache, never the
 * source of truth — on a cache miss (or a Redis error) the read falls through to the
 * wrapped repository and the result is written back to the cache.
 */
export class CachedPermissionRepository implements PermissionRepository {
  public constructor(
    private readonly inner: PermissionRepository,
    private readonly cacheClient: PermissionCacheClient,
    private readonly ttlSeconds: number = DEFAULT_TTL_SECONDS
  ) {}

  public async getPermissionsForRole(companyId: string, role: string): Promise<readonly string[]> {
    const key = cacheKey(companyId, role);

    const cached = await this.readCache(key);

    if (cached) {
      return cached;
    }

    const permissions = await this.inner.getPermissionsForRole(companyId, role);

    await this.writeCache(key, permissions);

    return permissions;
  }

  private async readCache(key: string): Promise<readonly string[] | undefined> {
    try {
      const cached = await this.cacheClient.get(key);

      return cached ? (JSON.parse(cached) as string[]) : undefined;
    } catch (error) {
      console.error("Redis permission cache read failed:", error);
      return undefined;
    }
  }

  private async writeCache(key: string, permissions: readonly string[]): Promise<void> {
    try {
      await this.cacheClient.set(key, JSON.stringify(permissions), "EX", this.ttlSeconds);
    } catch (error) {
      console.error("Redis permission cache write failed:", error);
    }
  }
}

import { logger, toErrorMessage } from "../../config/logger.js";
import type { PermissionCacheInvalidator } from "../../modules/ai-permissions/domain/ports/permission-cache-invalidator.js";
import type { PermissionRepository } from "../../modules/ai-permissions/domain/repository/permission.repository.js";

const DEFAULT_TTL_SECONDS = 300;

export interface PermissionCacheClient {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, mode: "EX", ttlSeconds: number): Promise<unknown>;
}

/**
 * Kept separate from `PermissionCacheClient` rather than widened into it: the
 * cache-aside decorator below must not gain the ability to delete, and the two
 * are wired to the same real ioredis client anyway.
 */
export interface PermissionCacheInvalidationClient {
  del(key: string): Promise<unknown>;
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
      logger.error("Redis permission cache read failed.", { errorMessage: toErrorMessage(error) });
      return undefined;
    }
  }

  private async writeCache(key: string, permissions: readonly string[]): Promise<void> {
    try {
      await this.cacheClient.set(key, JSON.stringify(permissions), "EX", this.ttlSeconds);
    } catch (error) {
      logger.error("Redis permission cache write failed.", { errorMessage: toErrorMessage(error) });
    }
  }
}

/**
 * Milestone 22 decision 4 — targeted invalidation of the exact key the
 * cache-aside decorator above writes, so an edited role or permission set takes
 * effect on the next request instead of after up to `DEFAULT_TTL_SECONDS`.
 *
 * It lives in this file because `cacheKey` does: the reader and the invalidator
 * must never be able to disagree about the key, and there is only one
 * definition of it.
 *
 * Never rejects (the port's contract). The write it follows has already been
 * persisted to Firestore — the permanent source of truth — so a Redis failure
 * here must not fail the request; the stale entry then expires on its TTL
 * exactly as it did before this milestone. The failure is still surfaced
 * through the existing `console` mechanism, with the key but never the cached
 * permissions.
 */
export class RedisPermissionCacheInvalidator implements PermissionCacheInvalidator {
  public constructor(private readonly cacheClient: PermissionCacheInvalidationClient) {}

  public async invalidate(companyId: string, mappedMainRole: string): Promise<void> {
    const key = cacheKey(companyId, mappedMainRole);

    try {
      await this.cacheClient.del(key);
    } catch (error) {
      logger.error("Redis permission cache invalidation failed.", {
        cacheKey: key,
        errorMessage: toErrorMessage(error)
      });
    }
  }
}

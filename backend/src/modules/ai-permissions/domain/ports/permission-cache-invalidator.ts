/**
 * Drops the cached permission list for one company + main-application role.
 *
 * Milestone 7 caches permissions cache-aside under
 * `permissions:<companyId>:<mappedMainRole>` with a 300-second TTL and no
 * invalidation path, which was correct while nothing could change a permission
 * set at runtime. Milestone 22 makes them editable, and the Excalidraw's own
 * Access Control trigger table names the consequence: "Role Updated → Refresh
 * permission cache if required." Without this port a revoked permission would
 * keep being granted for up to five minutes after the write succeeded.
 *
 * Contract: `invalidate` **never rejects**. It runs after the Firestore write
 * has already succeeded, so a Redis outage must not turn a persisted change
 * into a failed request — the cache entry then simply expires on its TTL as it
 * always did. The guarantee is implemented once, in the Redis adapter, so no
 * use case needs its own `try`/`catch` (the Milestone 20 `ActivityLogger` and
 * Milestone 21 `Notifier` shape).
 */
export interface PermissionCacheInvalidator {
  invalidate(companyId: string, mappedMainRole: string): Promise<void>;
}

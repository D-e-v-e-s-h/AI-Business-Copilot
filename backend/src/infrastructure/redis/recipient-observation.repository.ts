import { logger, toErrorMessage } from "../../config/logger.js";
import type { RecipientObservationThrottle } from "../../modules/notification-recipients/domain/ports/recipient-observation-throttle.js";

/**
 * How long one observed company/user/role stays "recently recorded". Matches
 * the Milestone 7 permission cache TTL, and for the same reason: five minutes
 * is short enough that the directory tracks reality and long enough that a busy
 * user costs one Firestore write per window instead of one per request.
 */
const DEFAULT_TTL_SECONDS = 300;

export interface RecipientObservationRedisClient {
  /**
   * `SET key value EX ttl NX` — the atomic claim. Resolves to "OK" when this
   * caller set the key, and to `null` when it already existed. One round trip,
   * and no read-then-write race between two instances serving the same user's
   * requests at the same moment.
   */
  set(key: string, value: string, mode: "EX", ttlSeconds: number, condition: "NX"): Promise<unknown>;
}

const throttleKey = (companyId: string, userId: string, role: string): string =>
  `recipient-observed:${companyId}:${userId}:${role}`;

/**
 * Redis-backed `RecipientObservationThrottle`.
 *
 * The `role` is part of the key on purpose: a user whose main-application role
 * changes gets a different key, so the new role is written to the directory on
 * their very next request rather than up to a window later. Recipient
 * resolution filters by permission and permissions follow the role, so a stale
 * role is a *wrongly addressed notification*, not merely a stale timestamp.
 *
 * **A Redis failure skips the recording rather than forcing it.** Both
 * directions are safe for the request — the caller never awaits and
 * `observe` never throws — so the choice is about what a Redis outage should
 * do to Firestore. Failing open would turn every authenticated request in the
 * system into a Firestore read plus write for as long as the outage lasted,
 * which is a second, larger failure caused by the first. Failing closed leaves
 * the directory exactly as it was: already-observed users still resolve, and
 * the next request after Redis recovers records the refresh. The failure is
 * logged with the key — identifiers only, exactly what
 * `RedisPermissionCacheInvalidator` logs — and never a token.
 */
export class RedisRecipientObservationThrottle implements RecipientObservationThrottle {
  public constructor(
    private readonly redisClient: RecipientObservationRedisClient,
    private readonly ttlSeconds: number = DEFAULT_TTL_SECONDS
  ) {}

  public async shouldRecord(companyId: string, userId: string, role: string): Promise<boolean> {
    const key = throttleKey(companyId, userId, role);

    try {
      return (await this.redisClient.set(key, "1", "EX", this.ttlSeconds, "NX")) !== null;
    } catch (error) {
      logger.error("Redis recipient observation throttle failed.", {
        throttleKey: key,
        errorMessage: toErrorMessage(error)
      });

      return false;
    }
  }
}

import { Redis } from "ioredis";

import { env } from "../../config/env.js";
import { logger, toErrorMessage } from "../../config/logger.js";

export const redis = new Redis(env.REDIS_URL, {
  enableReadyCheck: true,
  lazyConnect: true,
  maxRetriesPerRequest: null,
  retryStrategy: (attempt: number) => Math.min(attempt * 50, 2_000)
});

redis.on("error", (error: Error) => {
  logger.error("Redis client error.", { errorMessage: toErrorMessage(error) });
});

import assert from "node:assert/strict";
import test from "node:test";

import {
  RedisRecipientObservationThrottle,
  type RecipientObservationRedisClient
} from "../src/infrastructure/redis/recipient-observation.repository.js";
import { silenceConsoleError } from "./helpers/console.js";
import { FakeRedis } from "./helpers/redis.js";

/**
 * Milestone 25 — the throttle that keeps directory maintenance off the hot path
 * of every authenticated request, and its behaviour when Redis is unavailable.
 */

type RecordingRedis = RecipientObservationRedisClient & {
  calls: Array<{ key: string; mode: string; ttl: number; condition: string }>;
};

const recordingRedis = (): RecordingRedis => {
  const calls: RecordingRedis["calls"] = [];
  const inner = new FakeRedis();

  return {
    calls,
    set: async (key, value, mode, ttlSeconds, condition) => {
      calls.push({ key, mode, ttl: ttlSeconds, condition });
      return inner.set(key, value, mode, ttlSeconds, condition);
    }
  };
};

test("the first observation in a window is recorded and the next is not", async () => {
  const throttle = new RedisRecipientObservationThrottle(new FakeRedis());

  assert.equal(await throttle.shouldRecord("cmp_001", "usr_001", "Admin"), true);
  assert.equal(await throttle.shouldRecord("cmp_001", "usr_001", "Admin"), false);
  assert.equal(await throttle.shouldRecord("cmp_001", "usr_001", "Admin"), false);
});

test("different users of one company throttle independently", async () => {
  const throttle = new RedisRecipientObservationThrottle(new FakeRedis());

  assert.equal(await throttle.shouldRecord("cmp_001", "usr_001", "Admin"), true);
  assert.equal(await throttle.shouldRecord("cmp_001", "usr_002", "Admin"), true);
});

test("the same userId at two companies throttles independently", async () => {
  const throttle = new RedisRecipientObservationThrottle(new FakeRedis());

  assert.equal(await throttle.shouldRecord("cmp_001", "usr_001", "Admin"), true);
  assert.equal(await throttle.shouldRecord("cmp_002", "usr_001", "Admin"), true);
});

test("a role change is recorded immediately instead of waiting out the window", async () => {
  // The whole reason the role is part of the key: recipient resolution filters
  // by permission, and permissions follow the role, so a stale role means a
  // wrongly addressed notification — not merely a stale timestamp.
  const throttle = new RedisRecipientObservationThrottle(new FakeRedis());

  assert.equal(await throttle.shouldRecord("cmp_001", "usr_001", "Intern"), true);
  assert.equal(await throttle.shouldRecord("cmp_001", "usr_001", "Intern"), false);
  assert.equal(await throttle.shouldRecord("cmp_001", "usr_001", "Admin"), true);
});

test("the window is claimed atomically with SET EX NX", async () => {
  const redis = recordingRedis();

  await new RedisRecipientObservationThrottle(redis, 300).shouldRecord("cmp_001", "usr_001", "Admin");

  assert.deepEqual(redis.calls, [
    { key: "recipient-observed:cmp_001:usr_001:Admin", mode: "EX", ttl: 300, condition: "NX" }
  ]);
});

test("the TTL is configurable and defaults to the permission-cache window", async () => {
  const redis = recordingRedis();

  await new RedisRecipientObservationThrottle(redis).shouldRecord("cmp_001", "usr_001", "Admin");
  await new RedisRecipientObservationThrottle(redis, 60).shouldRecord("cmp_001", "usr_002", "Admin");

  assert.equal(redis.calls[0].ttl, 300);
  assert.equal(redis.calls[1].ttl, 60);
});

test("a Redis failure skips the recording instead of forcing one, and never throws", async () => {
  const logged: unknown[] = [];
  const restore = silenceConsoleError((...args) => logged.push(args));

  try {
    const failing: RecipientObservationRedisClient = {
      set: async () => {
        throw new Error("connection refused");
      }
    };

    // Failing open would turn every authenticated request in the system into a
    // Firestore read plus write for the duration of the outage — a second,
    // larger failure caused by the first.
    assert.equal(await new RedisRecipientObservationThrottle(failing).shouldRecord("cmp_001", "usr_001", "Admin"), false);
  } finally {
    restore();
  }

  const message = JSON.stringify(logged[0]);
  assert.match(message, /recipient-observed:cmp_001:usr_001:Admin/);
  assert.match(message, /connection refused/);
});

test("recording resumes once Redis recovers", async () => {
  let broken = true;
  const inner = new FakeRedis();
  const flaky: RecipientObservationRedisClient = {
    set: async (key, value, mode, ttl, condition) => {
      if (broken) {
        throw new Error("connection refused");
      }

      return inner.set(key, value, mode, ttl, condition);
    }
  };

  const throttle = new RedisRecipientObservationThrottle(flaky);
  const restore = silenceConsoleError();

  try {
    assert.equal(await throttle.shouldRecord("cmp_001", "usr_001", "Admin"), false);
  } finally {
    restore();
  }

  broken = false;
  assert.equal(await throttle.shouldRecord("cmp_001", "usr_001", "Admin"), true);
});

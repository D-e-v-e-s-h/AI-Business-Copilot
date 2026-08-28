import type { Request, RequestHandler, Response } from "express";

import { logger as applicationLogger, toErrorMessage, type Logger } from "../../config/logger.js";
import {
  preAuthRateLimitRules,
  postAuthRateLimitRules,
  rateLimitKey,
  resetSeconds,
  RATE_LIMIT_WINDOW_SECONDS,
  type RateLimitCounter,
  type RateLimitRule
} from "../../config/rate-limit.js";
import { AppError } from "../errors/app-error.js";
import { ERROR_CODES } from "../errors/error-codes.js";

/**
 * Rate limiting — Architecture_Design.excalidraw, "📘 Rate Limiting" and the
 * MIDDLEWARE ORDER / Security Flow diagrams (Milestone 29).
 *
 * Two middlewares, at the two positions the frozen order names:
 *
 *  - `preAuthRateLimit()` in `app.ts`, after the operational logger and **before
 *    `express.json`** — so a flood of unauthenticated, unroutable or malformed
 *    requests is shed before a body is parsed, and every shed request still
 *    carries an `X-Request-Id` and still produces its completion log.
 *  - `postAuthRateLimit()` on each router, immediately after `authenticateJwt()`
 *    and before `observeNotificationRecipient()` and `requirePermission(...)` —
 *    the first point at which a verified `companyId`/`userId` exists, and the
 *    last point before per-request work begins.
 *
 * BullMQ workers are exempt by construction: they never traverse Express, so
 * neither middleware exists on their path. That is the whole mechanism — there
 * is deliberately no exemption flag for a caller to set.
 */

export const RETRY_AFTER_HEADER = "Retry-After";
export const RATE_LIMIT_LIMIT_HEADER = "RateLimit-Limit";
export const RATE_LIMIT_REMAINING_HEADER = "RateLimit-Remaining";
export const RATE_LIMIT_RESET_HEADER = "RateLimit-Reset";

/** One rule's outcome for this request. */
type RuleOutcome = {
  rule: RateLimitRule;
  count: number;
  remaining: number;
  exceeded: boolean;
};

/**
 * The rule a client should pace itself against: fewest requests remaining, ties
 * broken by the smaller ceiling.
 *
 * A request can be counted against three rules at once, and only one set of
 * `RateLimit-*` headers can describe it, so it describes the binding one — the
 * budget that will run out first.
 */
const mostConstraining = (outcomes: RuleOutcome[]): RuleOutcome =>
  outcomes.reduce((tightest, outcome) =>
    outcome.remaining < tightest.remaining ||
    (outcome.remaining === tightest.remaining && outcome.rule.limit < tightest.rule.limit)
      ? outcome
      : tightest
  );

/**
 * `RateLimit-*` on every limited response, not only on a rejection.
 *
 * The Excalidraw lists the three under the 429's "Response", but a budget a
 * client learns only after it has been blocked cannot be used to avoid being
 * blocked. Emitting them on the way through is what makes them actionable, and
 * matches how these headers are defined everywhere else. `Retry-After` is
 * genuinely rejection-only and is set by the caller below.
 *
 * These are response *headers*: the frozen Chapter 9 response envelope is the
 * body, and it is untouched here.
 */
const setRateLimitHeaders = (response: Response, outcome: RuleOutcome, resetIn: number): void => {
  response.setHeader(RATE_LIMIT_LIMIT_HEADER, String(outcome.rule.limit));
  response.setHeader(RATE_LIMIT_REMAINING_HEADER, String(Math.max(0, outcome.remaining)));
  response.setHeader(RATE_LIMIT_RESET_HEADER, String(resetIn));
};

const tooManyRequests = (): AppError =>
  new AppError("Too many requests. Please retry shortly.", 429, ERROR_CODES.RATE_LIMITED);

export type RateLimitOptions = {
  counter?: RateLimitCounter;
  logger?: Logger;
  /** Injectable clock, so fixed-window behaviour is testable without waiting a minute. */
  now?: () => number;
};

type EnforceInput = {
  rules: RateLimitRule[];
  request: Request;
  response: Response;
  options: RateLimitOptions;
  /** Identifiers safe to attach to a fail-open log line. Never an IP. */
  logContext: { companyId?: string; userId?: string };
};

/**
 * Counts a request against every applicable rule and decides.
 *
 * The rules are counted **in parallel**, which is both faster (ioredis
 * auto-pipelines commands issued in the same tick, so three rules cost about one
 * round trip) and correct: a fixed window counts the request against every rule
 * it is subject to, so a request rejected by its endpoint limit must still
 * consume the user and company budget it actually spent reaching this point.
 * Short-circuiting on the first exceeded rule would let a caller pinned at one
 * limit hammer the others for free.
 */
const enforce = async ({ rules, request, response, options, logContext }: EnforceInput): Promise<AppError | undefined> => {
  if (rules.length === 0) {
    return undefined;
  }

  const now = (options.now ?? Date.now)();
  const log = options.logger ?? applicationLogger;

  let counts: number[];

  try {
    // Resolved through a runtime import rather than a static one — the
    // `requirePermission` pattern — so building a router never constructs the
    // Redis client, and tests inject their own counter.
    const counter =
      options.counter ??
      (await (await import("../../infrastructure/redis/rate-limit.repository.js")).getRateLimitCounter());

    counts = await Promise.all(rules.map((rule) => counter.hit(rateLimitKey(rule, now), RATE_LIMIT_WINDOW_SECONDS)));
  } catch (error) {
    // Fail-open (locked decision D4). A Redis outage must not deny API access:
    // failing closed would convert a cache failure into a total outage, which is
    // the same reasoning that makes the Milestone 7 permission cache fail open.
    //
    // Identifiers only, and deliberately no identity: the pre-auth identity is a
    // client IP, which the "identifiers only" rule gives no licence to record.
    // No `RateLimit-*` headers are set — there is no count to report, and a
    // fabricated one would be worse than none.
    log.warn("Rate limit counter unavailable; allowing request.", {
      requestId: request.requestId,
      scopes: rules.map((rule) => rule.scope).join(","),
      companyId: logContext.companyId,
      userId: logContext.userId,
      errorMessage: toErrorMessage(error)
    });

    return undefined;
  }

  const outcomes: RuleOutcome[] = rules.map((rule, index) => {
    const count = counts[index] ?? 0;

    return { rule, count, remaining: rule.limit - count, exceeded: count > rule.limit };
  });

  const resetIn = resetSeconds(now);

  setRateLimitHeaders(response, mostConstraining(outcomes), resetIn);

  if (!outcomes.some((outcome) => outcome.exceeded)) {
    return undefined;
  }

  response.setHeader(RETRY_AFTER_HEADER, String(resetIn));

  // Which scope was exceeded is deliberately not disclosed to the client: it
  // would tell a caller whether they had hit their own limit or their company's,
  // which is information about other users of the tenant.
  return tooManyRequests();
};

/**
 * Pre-auth layer, counted against `request.ip` (locked decision D3).
 *
 * `request.ip` is Express's own — there is no `X-Forwarded-For` parsing here, by
 * decision. Behind a proxy it is only meaningful once `trust proxy` is
 * configured; see `TRUST_PROXY` in `config/rate-limit.ts` and `app.ts`.
 */
export const preAuthRateLimit = (options: RateLimitOptions = {}): RequestHandler =>
  // Named, not anonymous: `app.routes.test.ts` asserts the middleware order on
  // the real app by handler name.
  function preAuthRateLimitMiddleware(request, response, next) {
    void enforce({
      rules: preAuthRateLimitRules(request.ip),
      request,
      response,
      options,
      logContext: {}
    })
      .then((rejection) => next(rejection))
      .catch((error: unknown) => next(error));
  };

/**
 * Post-auth layer: the user rule, the company ceiling, and the endpoint rule
 * where one applies — all three additive (locked decision D6).
 *
 * Mounted with `.use()`, so it runs before Express selects a route and before
 * `requirePermission` reaches Firestore or Redis. Without a verified user it
 * defers rather than inventing an identity; the pre-auth layer has already
 * counted such a request.
 */
export const postAuthRateLimit = (options: RateLimitOptions = {}): RequestHandler =>
  function postAuthRateLimitMiddleware(request, response, next) {
    const user = request.user;

    if (!user) {
      next();
      return;
    }

    const rules = postAuthRateLimitRules({
      method: request.method,
      // `baseUrl` is the mount ("/api/integrations") and `path` the remainder
      // ("/int-1/generate-tools"); neither carries the query string.
      path: `${request.baseUrl}${request.path}`,
      companyId: user.companyId,
      userId: user.userId
    });

    void enforce({
      rules,
      request,
      response,
      options,
      logContext: { companyId: user.companyId, userId: user.userId }
    })
      .then((rejection) => next(rejection))
      .catch((error: unknown) => next(error));
  };

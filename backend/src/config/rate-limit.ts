import { z } from "zod";

/**
 * Rate limiting — Architecture_Design.excalidraw, "📘 Rate Limiting"
 * (Milestone 29).
 *
 * The Copilot does not issue the JWT and cannot revoke it, so a limit is the
 * only bound on how fast one caller can drive OpenAI reasoning and outbound
 * calls into the customer's own business API. Two layers enforce it, at the two
 * positions the frozen MIDDLEWARE ORDER now names:
 *
 *   Request → Operational Logger → Pre-auth Rate Limit → JWT Auth
 *           → Post-auth Rate Limit → Authorization → Validation → Controller
 *
 * This module is the *policy*: the frozen numbers, the identities they are
 * counted against, and the pure functions that turn a request into the rules to
 * check. It is free of Express, Redis and every other framework — the
 * `config/logger.ts` shape, and for the same reason: a policy that can only be
 * exercised through a live HTTP stack is a policy nobody tests exhaustively.
 *
 * The limits are **constants, not configuration**. The Excalidraw states them as
 * architecture ("Limits (requests / 60 seconds)"), the same way it states the
 * 90-day retention and MAX_RETRIES = 2, and Milestone 29's scope explicitly
 * forbids adding anything the locked architecture does not require. An operator
 * who needs different numbers is making an architectural change, which belongs
 * on the canvas first.
 */

export const RATE_LIMIT_WINDOW_SECONDS = 60;

const RATE_LIMIT_WINDOW_MS = RATE_LIMIT_WINDOW_SECONDS * 1_000;

/**
 * The six counted scopes.
 *
 * The first three are the general layers — one per identity the architecture
 * names. The last three are the expensive endpoints: a chat turn costs several
 * OpenAI calls plus an outbound business-API call, tool generation costs one
 * embedding per generated tool, and a connection test is an outbound request to
 * a caller-influenced host.
 */
export const RATE_LIMIT_SCOPES = ["ip", "user", "company", "chat", "generate-tools", "test-connection"] as const;

export type RateLimitScope = (typeof RATE_LIMIT_SCOPES)[number];

/** Requests permitted per scope, per fixed 60-second window. */
export const RATE_LIMITS: Readonly<Record<RateLimitScope, number>> = {
  ip: 100,
  user: 60,
  company: 300,
  chat: 20,
  "generate-tools": 5,
  "test-connection": 10
};

/**
 * One counted rule: a scope, the identity it is counted against, and the
 * ceiling for that pair.
 *
 * `identity` never reaches a log line or a response — only `scope` does. It can
 * be a client IP, which is the one identifier in this module that is arguably
 * personal data and which the Excalidraw's "identifiers only" rule gives no
 * licence to record.
 */
export type RateLimitRule = {
  scope: RateLimitScope;
  identity: string;
  limit: number;
};

/**
 * The endpoint table.
 *
 * Matching happens on the mounted path rather than on `request.route`, because
 * the post-auth limiter is registered with `.use()` — it runs before Express has
 * selected a route, which is exactly what makes it able to shed load before any
 * per-route work happens. `routePattern` is not used for matching; it is the
 * declaration `test/rate-limit-routes.test.ts` pins against the real routers, so
 * a renamed or removed route fails a test instead of silently dropping its
 * stricter limit.
 */
export type EndpointRateLimit = {
  scope: RateLimitScope;
  method: string;
  path: RegExp;
  /** The mounted route this rule is meant to cover, for the drift pin. */
  routePattern: string;
};

export const ENDPOINT_RATE_LIMITS: readonly EndpointRateLimit[] = [
  {
    scope: "chat",
    method: "POST",
    path: /^\/api\/chat\/applications\/[^/]+\/messages$/,
    routePattern: "POST /api/chat/applications/:applicationId/messages"
  },
  {
    scope: "generate-tools",
    method: "POST",
    path: /^\/api\/integrations\/[^/]+\/generate-tools$/,
    routePattern: "POST /api/integrations/:integrationId/generate-tools"
  },
  {
    scope: "test-connection",
    method: "POST",
    path: /^\/api\/integrations\/[^/]+\/test-connection$/,
    routePattern: "POST /api/integrations/:integrationId/test-connection"
  }
];

/**
 * The pre-auth layer: one rule, counted against the client IP.
 *
 * An IP the runtime cannot determine yields **no rule at all** rather than a
 * rule against a placeholder. Counting every such request against one shared
 * `"unknown"` bucket would let one unidentifiable caller exhaust the budget of
 * every other, which turns a limiter into an outage. The post-auth layer still
 * covers anything that reaches it.
 */
export const preAuthRateLimitRules = (ip: string | undefined): RateLimitRule[] =>
  typeof ip === "string" && ip.length > 0 ? [{ scope: "ip", identity: ip, limit: RATE_LIMITS.ip }] : [];

export type PostAuthRateLimitInput = {
  method: string;
  /** The full mounted path, without query string — `request.baseUrl + request.path`. */
  path: string;
  companyId: string;
  userId: string;
};

/**
 * The post-auth layer: the user rule, the company ceiling, and the endpoint rule
 * when one applies.
 *
 * The endpoint rule is **additional, never a replacement** — the frozen wording,
 * and the reason this returns a list rather than "the most specific rule". An
 * expensive request is counted against its endpoint limit *and* against the
 * general user and company limits, so twenty chat turns still consume twenty of
 * that user's sixty general requests.
 */
export const postAuthRateLimitRules = (input: PostAuthRateLimitInput): RateLimitRule[] => {
  const rules: RateLimitRule[] = [
    { scope: "user", identity: `${input.companyId}:${input.userId}`, limit: RATE_LIMITS.user },
    { scope: "company", identity: input.companyId, limit: RATE_LIMITS.company }
  ];

  for (const endpoint of ENDPOINT_RATE_LIMITS) {
    if (endpoint.method === input.method.toUpperCase() && endpoint.path.test(input.path)) {
      // Per user, per the frozen table — a company's twenty chat turns would be
      // one busy user's worth, not a tenant ceiling.
      rules.push({
        scope: endpoint.scope,
        identity: `${input.companyId}:${input.userId}`,
        limit: RATE_LIMITS[endpoint.scope]
      });
    }
  }

  return rules;
};

/** Start of the fixed window containing `nowMs`, in epoch milliseconds. */
export const windowStartMs = (nowMs: number): number => Math.floor(nowMs / RATE_LIMIT_WINDOW_MS) * RATE_LIMIT_WINDOW_MS;

/**
 * The counter key.
 *
 * The window start is *in the key*, which is what makes this a fixed window with
 * no bookkeeping: a new window is a new key, the previous one expires on its own
 * TTL, and the reset time is computable from the clock alone without asking
 * Redis. The `ratelimit:` prefix keeps these keys distinct from every other
 * Redis user in this backend (`tools:`, `tool-vectors:`, `recipient-observed:`,
 * and BullMQ's own).
 */
export const rateLimitKey = (rule: RateLimitRule, nowMs: number): string =>
  `ratelimit:${rule.scope}:${rule.identity}:${windowStartMs(nowMs)}`;

/**
 * Whole seconds until the current window resets, floored at 1.
 *
 * Never 0: `Retry-After: 0` invites an immediate retry that is certain to be
 * rejected again, so the last fraction of a second rounds up.
 */
export const resetSeconds = (nowMs: number): number =>
  Math.max(1, Math.ceil((windowStartMs(nowMs) + RATE_LIMIT_WINDOW_MS - nowMs) / 1_000));

/**
 * A fixed-window counter. One method, so the Redis adapter stays a handful of
 * lines and a test can substitute a map.
 *
 * Returns the request's own count within the window — 1 for the first. It may
 * reject; the *decision* about what a counter failure means to a request is the
 * middleware's (fail-open), deliberately kept in one place rather than spread
 * across every implementation.
 */
export interface RateLimitCounter {
  hit(key: string, windowSeconds: number): Promise<number>;
}

/**
 * `TRUST_PROXY` — optional, unset by default.
 *
 * The locked decision is to use Express's own `request.ip` and to implement no
 * `X-Forwarded-For` parsing of our own. `request.ip` is only meaningful behind a
 * proxy once Express is told which hops to trust, and the correct value is
 * deployment-specific: there is no safe default, because trusting every proxy
 * makes the pre-auth identity spoofable by any client that sets a header, and
 * trusting none puts every request behind a load balancer into a single bucket.
 *
 * So it is left unset — Express's own default, `false` — and named here so a
 * deployment can configure it without a code change. Accepted values are
 * Express's: `true`/`false`, a hop count, or a comma-separated list of trusted
 * addresses or subnets.
 */
export const trustProxySchema = z.string().trim().min(1).optional();

export type TrustProxySetting = boolean | number | string;

/**
 * Reads `TRUST_PROXY` straight from `process.env`, exactly as
 * `resolveLogLevel` reads `LOG_LEVEL` and for the same reason: `app.ts` must be
 * importable without `config/env.ts`, which exits the process on invalid
 * configuration. `config/env.ts` still declares the variable, so an unusable
 * value fails startup with a named variable; this only reads.
 */
export const resolveTrustProxySetting = (source: NodeJS.ProcessEnv = process.env): TrustProxySetting | undefined => {
  const parsed = trustProxySchema.safeParse(source.TRUST_PROXY === undefined ? undefined : source.TRUST_PROXY);

  return parsed.success ? resolveTrustProxy(parsed.data) : undefined;
};

export const resolveTrustProxy = (value: string | undefined): TrustProxySetting | undefined => {
  if (value === undefined) {
    return undefined;
  }

  if (value === "true") {
    return true;
  }

  if (value === "false") {
    return false;
  }

  // A bare integer is Express's "number of hops to trust". Parsed strictly, so
  // "2 hops" is passed through as an address list rather than silently becoming 2.
  if (/^\d+$/.test(value)) {
    return Number(value);
  }

  return value;
};

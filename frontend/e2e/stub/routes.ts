import { CHAT_TRIGGERS, HOSTILE_REQUEST_ID, INTERNAL_ERROR_MESSAGE } from "./config";
import {
  activityLogs,
  analytics,
  applications,
  CHAT_REPLY,
  conversations,
  notifications,
  permissions,
  reports,
  roles,
  unreadNotificationCount
} from "./data";
import { fails, ok, paged, pageOf, readPaging, type StubResponse } from "./envelopes";

/**
 * The route table.
 *
 * **Only the routes the twelve specs actually reach.** This is not a second
 * backend and must not become one: every entry below exists because a page under
 * test issues that exact request, and anything else falls through to the
 * unmatched handler, which fails the run loudly rather than answering politely.
 *
 * Paths and query parameters follow `packages/api-client/src/feature/*.ts`,
 * which is the contract the real client sends.
 */

export interface StubRequest {
  method: string;
  pathname: string;
  query: URLSearchParams;
  /** Parsed JSON body, or `undefined` for a bodyless request. */
  body: unknown;
}

interface Route {
  method: string;
  pattern: RegExp;
  handler: (request: StubRequest, params: string[]) => StubResponse;
}

const route = (method: string, pattern: RegExp, handler: Route["handler"]): Route => ({ method, pattern, handler });

/**
 * `POST /api/chat/applications/:applicationId/messages` — the one route the
 * widget calls, and the only route in this file that can answer more than one
 * way.
 *
 * The branch is chosen from the message the user typed, which keeps the stub
 * **stateless**: no control endpoint, no ordering between specs, nothing to
 * reset between them. A spec that wants a server failure types a message asking
 * for one, and the assertion that follows is about what the browser did with it.
 */
const chat = (request: StubRequest): StubResponse => {
  const body = (request.body ?? {}) as { message?: unknown; conversationId?: unknown };
  const message = typeof body.message === "string" ? body.message : "";

  switch (message) {
    case CHAT_TRIGGERS.serverError:
      // A backend exception's own words, which Milestone 56 exists to contain.
      return fails(500, "INTERNAL_SERVER_ERROR", INTERNAL_ERROR_MESSAGE);

    case CHAT_TRIGGERS.hostileRequestId:
      // The Milestone 57 case: the response is not necessarily the backend's, so
      // the echoed correlation id is not necessarily bounded.
      return fails(500, "INTERNAL_SERVER_ERROR", INTERNAL_ERROR_MESSAGE, {
        headers: { "X-Request-Id": HOSTILE_REQUEST_ID }
      });

    case CHAT_TRIGGERS.rateLimited:
      return fails(429, "RATE_LIMITED", "Too many requests.");

    case CHAT_TRIGGERS.malformed:
      // A 200 that is not JSON at all — a proxy or WAF page slipped in front of
      // the API. The client raises CLIENT_MALFORMED_RESPONSE for it.
      return {
        status: 200,
        rawBody: "<!doctype html><html><body>Gateway interstitial</body></html>",
        contentType: "text/html; charset=utf-8"
      };

    default:
      return ok({
        conversationId: typeof body.conversationId === "string" ? body.conversationId : "conversation-e2e",
        messageId: `message-${String(message.length)}`,
        message: CHAT_REPLY
      });
  }
};

const routes: Route[] = [
  // --- Integrations ("Applications" in the dashboard) ------------------------
  route("GET", /^\/api\/integrations$/, (request) => {
    const { page, limit } = readPaging(request.query);
    const status = request.query.get("status");
    const matching = status === null ? applications : applications.filter((item) => item.status === status);

    return pageOf(matching, page, limit);
  }),

  route("GET", /^\/api\/integrations\/([^/]+)$/, (_request, params) => {
    const integrationId = decodeURIComponent(params[0] ?? "");
    const application = applications.find((item) => item.integrationId === integrationId);

    return application === undefined ? fails(404, "NOT_FOUND", "Integration not found.") : ok(application);
  }),

  // --- Chat ------------------------------------------------------------------
  route("POST", /^\/api\/chat\/applications\/([^/]+)\/messages$/, chat),

  route("GET", /^\/api\/chat\/conversations$/, (request) => {
    const { page, limit } = readPaging(request.query);
    const applicationId = request.query.get("applicationId");
    const matching =
      applicationId === null ? [] : conversations.filter((item) => item.applicationId === applicationId);

    return pageOf(matching, page, limit);
  }),

  // --- Notifications ---------------------------------------------------------
  route("GET", /^\/api\/notifications$/, (request) => {
    const { page, limit } = readPaging(request.query);
    const isRead = request.query.get("isRead");
    const matching =
      isRead === null ? notifications : notifications.filter((item) => item.isRead === (isRead === "true"));
    const start = (page - 1) * limit;

    /**
     * `unreadCount` sits deliberately outside `pagination` and counts the whole
     * collection rather than the page — which is why the dashboard reads this
     * route in the client's `envelope` mode, and why a filtered page can
     * legitimately show none while the count reads one.
     */
    return paged(
      matching.slice(start, start + limit),
      { page, limit, total: matching.length },
      { unreadCount: unreadNotificationCount }
    );
  }),

  // --- Access control --------------------------------------------------------
  route("GET", /^\/api\/access-control\/roles$/, (request) => {
    const { page, limit } = readPaging(request.query);
    const isActive = request.query.get("isActive");
    const matching = isActive === null ? roles : roles.filter((item) => item.isActive === (isActive === "true"));

    return pageOf(matching, page, limit);
  }),

  route("GET", /^\/api\/access-control\/permissions$/, () => ok(permissions)),

  // --- Activity logs ---------------------------------------------------------
  route("GET", /^\/api\/activity-logs$/, (request) => {
    const { page, limit } = readPaging(request.query);

    return pageOf(activityLogs, page, limit);
  }),

  // --- Analytics -------------------------------------------------------------
  // Before the company-wide listing below: a bare array with no `pagination`
  // block, exactly as the per-application route answers (Milestone 47).
  route("GET", /^\/api\/analytics\/application\/([^/]+)$/, (_request, params) => {
    const applicationId = decodeURIComponent(params[0] ?? "");

    return ok(analytics.filter((item) => item.applicationId === applicationId));
  }),

  route("GET", /^\/api\/analytics$/, (request) => {
    const { page, limit } = readPaging(request.query);

    return pageOf(analytics, page, limit);
  }),

  // --- Reports ---------------------------------------------------------------
  route("GET", /^\/api\/reports$/, (request) => {
    const { page, limit } = readPaging(request.query);
    const applicationId = request.query.get("applicationId");
    const matching =
      applicationId === null ? reports : reports.filter((item) => item.applicationId === applicationId);

    return pageOf(matching, page, limit);
  }),

  /**
   * `GET /api/report-settings/:applicationId` answers 404 deliberately.
   *
   * "Never configured" is every application's starting state, and the dashboard
   * resolves this one 404 to `null` and renders a create form (Milestone 46).
   * The route is registered so that this is a *decided* answer rather than an
   * unmatched path the run would fail on.
   */
  route("GET", /^\/api\/report-settings\/([^/]+)$/, () =>
    fails(404, "NOT_FOUND", "No report settings configured for this application.")
  )
];

/** Resolves a request against the table, or `null` when nothing matches. */
export const resolveRoute = (request: StubRequest): StubResponse | null => {
  for (const candidate of routes) {
    if (candidate.method !== request.method) {
      continue;
    }

    const match = candidate.pattern.exec(request.pathname);

    if (match !== null) {
      return candidate.handler(request, match.slice(1));
    }
  }

  return null;
};

/** Exposed for the stub's start-up log, so a run states how much surface it answers. */
export const routeCount = routes.length;

import express from "express";

import { resolveTrustProxySetting } from "./config/rate-limit.js";
import { accessControlRoutes } from "./modules/ai-roles/routes/access-control.routes.js";
import { activityLogRoutes } from "./modules/activity-logs/routes/activity-log.routes.js";
import { analyticsRoutes } from "./modules/analytics/routes/analytics.routes.js";
import { chatRoutes } from "./modules/chat/routes/chat.routes.js";
import { healthRoutes } from "./modules/health/routes/health.routes.js";
import { integrationRoutes } from "./modules/integrations/routes/integration.routes.js";
import { notificationRoutes } from "./modules/notifications/routes/notification.routes.js";
import { reportRoutes } from "./modules/reports/routes/report.routes.js";
import { reportSettingsRoutes } from "./modules/report-settings/routes/report-settings.routes.js";
import { AppError } from "./shared/errors/app-error.js";
import { ERROR_CODES } from "./shared/errors/error-codes.js";
import { corsMiddleware } from "./shared/middleware/cors.middleware.js";
import { errorMiddleware } from "./shared/middleware/error.middleware.js";
import { requestLogger } from "./shared/middleware/logger.middleware.js";
import { preAuthRateLimit } from "./shared/middleware/rateLimit.middleware.js";

export const app = express();

app.disable("x-powered-by");

// Milestone 29. `request.ip` — which the pre-auth rate limit counts against — is
// the socket address unless Express is told which proxy hops to trust, and the
// correct value is deployment-specific. Left at Express's own default (`false`)
// when `TRUST_PROXY` is unset: trusting every proxy unconditionally would let any
// client spoof its own pre-auth identity with a forwarded header, which is worse
// than bucketing a whole load balancer together. There is deliberately no
// `X-Forwarded-For` parsing anywhere in this codebase.
//
// Read from `process.env` rather than through `config/env.ts`, which exits the
// process on invalid configuration: `app.ts` is imported by tests that never
// load an environment, and a module that could take the process down on import
// has no business at the top of the application graph. `config/env.ts` still
// declares TRUST_PROXY, so an unusable value fails a real startup by name.
const trustProxy = resolveTrustProxySetting();

if (trustProxy !== undefined) {
  app.set("trust proxy", trustProxy);
}

// Architecture_Design.excalidraw MIDDLEWARE ORDER:
//   Request → Operational Logger → JWT Authentication Middleware → …
//
// First, and deliberately ahead of `express.json` as well as of every router.
// A body-parser rejection never reaches a route, an unauthenticated request
// never reaches a controller and an unknown path matches nothing at all — so a
// logger mounted any later would miss the three failures most worth seeing, and
// those responses would carry no `X-Request-Id` for a caller to quote.
app.use(requestLogger());

// Architecture_Design.excalidraw MIDDLEWARE ORDER (Milestone 38):
//   Request → Operational Logger ├── GET /health ──► Health Controller
//                                │                        │
//                                ▼                        ▼
//                          Pre-auth Rate Limit      Health Response
//
// Second, immediately after the logger, and the position is the point: a probe
// still receives an `X-Request-Id` and still produces a completion log, while
// sitting ahead of *everything* else — the pre-auth rate limit, `express.json`,
// and every router. A probe carries no JWT and no body, and it must answer whether or not
// Redis is reachable, so any middleware between here and the handler could only
// make a healthy instance look unhealthy.
//
// It is a liveness probe and checks no dependency; see health.controller.ts for
// why, which is a direct consequence of Milestone 36's fail-open behaviour.
app.use(healthRoutes);

// Architecture_Design.excalidraw MIDDLEWARE ORDER (Milestone 42):
//   Request → Operational Logger → CORS → Pre-auth Rate Limit → JWT Auth → …
//
// Third, after the health branch and deliberately ahead of the rate limit, the
// body parser and every router. A CORS preflight is an `OPTIONS` carrying no
// JWT and no body: mounted any later it would be rate limited, parsed or
// answered 401, and every browser request in the product would fail on a
// question the browser only asked in advance.
//
// `/health` sits above it and gets no CORS headers, which is correct — it is an
// operational probe, not part of the browser-facing API surface.
app.use(corsMiddleware());

// Architecture_Design.excalidraw MIDDLEWARE ORDER (Milestone 29):
//   Request → Operational Logger → CORS → Pre-auth Rate Limit → JWT Auth → …
//
// Second, and deliberately still ahead of `express.json`: a flood of malformed
// bodies, unknown paths or unauthenticated probes should be shed before a body
// is parsed and before a router is consulted. It sits after the logger so a shed
// request still receives an `X-Request-Id` and still produces a completion log —
// a 429 nobody can correlate would defeat the point of recording it.
app.use(preAuthRateLimit());

app.use(express.json({ limit: "1mb" }));

app.use("/api/integrations", integrationRoutes);
app.use("/api/chat", chatRoutes);
app.use("/api/analytics", analyticsRoutes);
app.use("/api/report-settings", reportSettingsRoutes);
app.use("/api/reports", reportRoutes);
app.use("/api/activity-logs", activityLogRoutes);
app.use("/api/notifications", notificationRoutes);
app.use("/api/access-control", accessControlRoutes);

// Terminal not-found handler. Without it Express falls back to its built-in
// finalhandler, which answers an unmatched path with an HTML error page — so a
// mistyped URL is the one 404 a client cannot parse like every other error.
// Routing it through AppError keeps the frozen Chapter 9 envelope and the
// NOT_FOUND code identical to a 404 raised by a use case.
app.use((_request, _response, next) => {
  next(new AppError("Route not found.", 404, ERROR_CODES.NOT_FOUND));
});

// Must be registered after routes: Express only invokes error-handling
// middleware registered after the point where next(error) was called.
app.use(errorMiddleware);

import express from "express";

import { accessControlRoutes } from "./modules/ai-roles/routes/access-control.routes.js";
import { activityLogRoutes } from "./modules/activity-logs/routes/activity-log.routes.js";
import { analyticsRoutes } from "./modules/analytics/routes/analytics.routes.js";
import { chatRoutes } from "./modules/chat/routes/chat.routes.js";
import { integrationRoutes } from "./modules/integrations/routes/integration.routes.js";
import { notificationRoutes } from "./modules/notifications/routes/notification.routes.js";
import { reportRoutes } from "./modules/reports/routes/report.routes.js";
import { reportSettingsRoutes } from "./modules/report-settings/routes/report-settings.routes.js";
import { AppError } from "./shared/errors/app-error.js";
import { ERROR_CODES } from "./shared/errors/error-codes.js";
import { errorMiddleware } from "./shared/middleware/error.middleware.js";
import { requestLogger } from "./shared/middleware/logger.middleware.js";

export const app = express();

app.disable("x-powered-by");

// Architecture_Design.excalidraw MIDDLEWARE ORDER:
//   Request → Operational Logger → JWT Authentication Middleware → …
//
// First, and deliberately ahead of `express.json` as well as of every router.
// A body-parser rejection never reaches a route, an unauthenticated request
// never reaches a controller and an unknown path matches nothing at all — so a
// logger mounted any later would miss the three failures most worth seeing, and
// those responses would carry no `X-Request-Id` for a caller to quote.
app.use(requestLogger());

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

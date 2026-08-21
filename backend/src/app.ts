import express from "express";

import { analyticsRoutes } from "./modules/analytics/routes/analytics.routes.js";
import { chatRoutes } from "./modules/chat/routes/chat.routes.js";
import { integrationRoutes } from "./modules/integrations/routes/integration.routes.js";
import { errorMiddleware } from "./shared/middleware/error.middleware.js";

export const app = express();

app.disable("x-powered-by");
app.use(express.json({ limit: "1mb" }));

app.use("/api/integrations", integrationRoutes);
app.use("/api/chat", chatRoutes);
app.use("/api/analytics", analyticsRoutes);

// Must be registered after routes: Express only invokes error-handling
// middleware registered after the point where next(error) was called.
app.use(errorMiddleware);

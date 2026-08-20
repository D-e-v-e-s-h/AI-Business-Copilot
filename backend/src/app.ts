import express from "express";

import { integrationRoutes } from "./modules/integrations/routes/integration.routes.js";
import { errorMiddleware } from "./shared/middleware/error.middleware.js";

export const app = express();

app.disable("x-powered-by");
app.use(express.json({ limit: "1mb" }));

app.use("/api/integrations", integrationRoutes);

// Must be registered after routes: Express only invokes error-handling
// middleware registered after the point where next(error) was called.
app.use(errorMiddleware);

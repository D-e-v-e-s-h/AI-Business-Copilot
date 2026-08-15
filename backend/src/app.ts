import express from "express";

import { errorMiddleware } from "./shared/middleware/error.middleware.js";

export const app = express();

app.disable("x-powered-by");
app.use(express.json({ limit: "1mb" }));
app.use(errorMiddleware);

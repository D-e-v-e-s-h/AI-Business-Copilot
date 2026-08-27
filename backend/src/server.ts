import { app } from "./app.js";
import { env } from "./config/env.js";
import { logger, toErrorMessage } from "./config/logger.js";
import { startReportJobs, stopReportJobs } from "./jobs/report.job.js";
import { startSwaggerSyncJobs, stopSwaggerSyncJobs } from "./jobs/swagger-sync.job.js";

const server = app.listen(env.PORT, () => {
  logger.info("AI Business Copilot backend listening.", { port: env.PORT, environment: env.NODE_ENV });
});

// Background report scheduling and Swagger synchronization run alongside the
// API. A queue that cannot be reached must not take the HTTP server down with
// it: the failure is logged and the API keeps serving requests. The two are
// started independently so one unavailable queue never disables the other.
void startReportJobs().catch((error: unknown) => {
  logger.error("Failed to start background report jobs.", { errorMessage: toErrorMessage(error) });
});

void startSwaggerSyncJobs().catch((error: unknown) => {
  logger.error("Failed to start background Swagger sync jobs.", { errorMessage: toErrorMessage(error) });
});

const shutdown = (signal: string): void => {
  logger.info("Shutdown signal received.", { signal });
  server.close((error) => {
    void Promise.allSettled([stopReportJobs(), stopSwaggerSyncJobs()])
      .then((results) => {
        for (const result of results) {
          if (result.status === "rejected") {
            logger.error("Failed to stop background jobs cleanly.", {
              errorMessage: toErrorMessage(result.reason)
            });
          }
        }
      })
      .finally(() => {
        if (error) {
          logger.error("Failed to close server cleanly.", { errorMessage: toErrorMessage(error) });
          process.exit(1);
        }

        process.exit(0);
      });
  });
};

process.once("SIGINT", () => shutdown("SIGINT"));
process.once("SIGTERM", () => shutdown("SIGTERM"));

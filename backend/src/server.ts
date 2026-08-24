import { app } from "./app.js";
import { env } from "./config/env.js";
import { startReportJobs, stopReportJobs } from "./jobs/report.job.js";
import { startSwaggerSyncJobs, stopSwaggerSyncJobs } from "./jobs/swagger-sync.job.js";

const server = app.listen(env.PORT, () => {
  console.info(`AI Business Copilot backend listening on port ${env.PORT} (${env.NODE_ENV})`);
});

// Background report scheduling and Swagger synchronization run alongside the
// API. A queue that cannot be reached must not take the HTTP server down with
// it: the failure is logged and the API keeps serving requests. The two are
// started independently so one unavailable queue never disables the other.
void startReportJobs().catch((error: unknown) => {
  console.error("Failed to start background report jobs:", error);
});

void startSwaggerSyncJobs().catch((error: unknown) => {
  console.error("Failed to start background Swagger sync jobs:", error);
});

const shutdown = (signal: string): void => {
  console.info(`${signal} received; shutting down.`);
  server.close((error) => {
    void Promise.allSettled([stopReportJobs(), stopSwaggerSyncJobs()])
      .then((results) => {
        for (const result of results) {
          if (result.status === "rejected") {
            console.error("Failed to stop background jobs cleanly:", result.reason);
          }
        }
      })
      .finally(() => {
        if (error) {
          console.error("Failed to close server cleanly:", error);
          process.exit(1);
        }

        process.exit(0);
      });
  });
};

process.once("SIGINT", () => shutdown("SIGINT"));
process.once("SIGTERM", () => shutdown("SIGTERM"));

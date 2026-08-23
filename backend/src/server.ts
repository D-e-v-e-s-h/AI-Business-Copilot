import { app } from "./app.js";
import { env } from "./config/env.js";
import { startReportJobs, stopReportJobs } from "./jobs/report.job.js";

const server = app.listen(env.PORT, () => {
  console.info(`AI Business Copilot backend listening on port ${env.PORT} (${env.NODE_ENV})`);
});

// Background report scheduling runs alongside the API. A queue that cannot be
// reached must not take the HTTP server down with it: the failure is logged and
// the API keeps serving requests.
void startReportJobs().catch((error: unknown) => {
  console.error("Failed to start background report jobs:", error);
});

const shutdown = (signal: string): void => {
  console.info(`${signal} received; shutting down.`);
  server.close((error) => {
    void stopReportJobs()
      .catch((stopError: unknown) => {
        console.error("Failed to stop background report jobs cleanly:", stopError);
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

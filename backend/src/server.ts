import { app } from "./app.js";
import { env } from "./config/env.js";
import { logger, toErrorMessage } from "./config/logger.js";
import { startReportJobs, stopReportJobs } from "./jobs/report.job.js";
import { startSwaggerSyncJobs, stopSwaggerSyncJobs } from "./jobs/swagger-sync.job.js";
import { createCrashHandler, createShutdownHandler } from "./shutdown.js";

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

// Milestone 33. The routine itself lives in `shutdown.ts` so it can be tested
// without binding a port or exiting the process; this file stays wiring. It
// stops the queue workers in parallel with HTTP draining and force-exits at
// SHUTDOWN_DEADLINE_MS, where previously both waited on `server.close` firing
// a callback that a single hung request could withhold forever.
const shutdown = createShutdownHandler({
  server,
  stopBackgroundJobs: [stopReportJobs, stopSwaggerSyncJobs],
  exit: (code) => process.exit(code)
});

process.once("SIGINT", () => shutdown("SIGINT"));
process.once("SIGTERM", () => shutdown("SIGTERM"));

// Milestone 34. Node's default for both is to print and exit immediately, which
// skipped the drain above entirely — so the failure most likely to end this
// process was the one that abandoned in-flight work and left a BullMQ job to
// time its lock out. Both now take the same bounded path a signal does, and
// exit non-zero however cleanly it completes.
//
// `.on`, not `.once`: a second crash while the first is draining must still be
// logged, and it raises the exit-code floor rather than starting a second drain.
const crashed = createCrashHandler(shutdown);

process.on("uncaughtException", (error: unknown) => crashed("uncaughtException", error));
process.on("unhandledRejection", (reason: unknown) => crashed("unhandledRejection", reason));

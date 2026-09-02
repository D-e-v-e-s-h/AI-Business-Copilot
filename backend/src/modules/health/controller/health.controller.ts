import type { RequestHandler } from "express";

/**
 * The Excalidraw "Health / Readiness API" — Milestone 38.
 *
 * `GET /health`, public, no authentication and no permission, for a load
 * balancer or orchestrator to probe.
 *
 * **It checks nothing.** That is the design, not an omission: the endpoint
 * reports that this process is alive and its event loop is turning, and
 * deliberately does not reach Firestore, Redis, OpenAI or the customer's API.
 *
 * The reason is Milestone 36. A Redis outage is now a **degraded but serving**
 * state — the rate limiter and the permission cache both fail open, by decisions
 * Milestones 29 and 7 made deliberately, so the API keeps answering. A probe
 * that failed on Redis would pull every instance out of rotation for exactly the
 * condition the application was built to survive, converting a degraded service
 * into a total outage. The same argument applies to Firestore: a request that
 * needs it will fail on its own and be visible through the Milestone 28
 * completion log, which is where a dependency failure belongs.
 *
 * So this is a liveness probe. What it proves is real and worth proving: the
 * process is up, listening, and not wedged — which is what a supervisor needs to
 * decide whether to restart or to route traffic.
 *
 * `uptimeSeconds` is included because it is the one thing a probe response can
 * say that a status code cannot: an instance whose uptime keeps resetting is
 * crash-looping, and Milestone 34's crash handler makes that a bounded drain
 * rather than an instant exit, so the restart is otherwise easy to miss.
 */

/** Whole seconds since this process started. Injectable so the response is testable. */
export type HealthClock = () => number;

export type HealthControllerOptions = {
  uptimeSeconds?: HealthClock;
  now?: () => Date;
};

export const healthController = (options: HealthControllerOptions = {}): RequestHandler => {
  const uptimeSeconds = options.uptimeSeconds ?? (() => Math.floor(process.uptime()));
  const now = options.now ?? (() => new Date());

  // Named rather than anonymous, like every other middleware in this codebase:
  // `app.routes.test.ts` asserts the real application's middleware order by
  // handler name, and this route's position in that order is the whole point.
  return function healthCheckHandler(_request, response) {
    // The frozen Chapter 9 envelope, unchanged. A probe only reads the status
    // code, so nothing here needs a shape of its own — and inventing one would
    // make this the second exception to the envelope (after Milestone 27's
    // binary PDF download) for no benefit at all.
    response.status(200).json({
      success: true,
      message: "OK",
      data: {
        status: "ok",
        uptimeSeconds: uptimeSeconds(),
        timestamp: now().toISOString()
      }
    });
  };
};

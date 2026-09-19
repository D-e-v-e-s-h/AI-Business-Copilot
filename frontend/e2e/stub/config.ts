/**
 * The one place the three servers, the two origins and the two fixture
 * identities are named. Imported by the stub, by `playwright.config.ts` and by
 * the specs, so a port exists in exactly one place.
 *
 * The ports are deliberately **not** the product's own. `Architecture_Design.excalidraw`
 * puts the backend on 5000, the dashboard on 3000 and demo-host on 3001, and the
 * widget's dev harness takes 3002. A developer running the real stack must be
 * able to run this suite beside it without either one taking the other's port.
 */

export const STUB_PORT = 5099;
export const DASHBOARD_PORT = 3100;
export const DEMO_HOST_PORT = 3101;

export const STUB_BASE_URL = `http://localhost:${STUB_PORT}`;
export const DASHBOARD_BASE_URL = `http://localhost:${DASHBOARD_PORT}`;
export const DEMO_HOST_BASE_URL = `http://localhost:${DEMO_HOST_PORT}`;

/**
 * Platform origins — the `ALLOWED_ORIGINS` half of `backend/src/config/cors.ts`.
 * The dashboard, and nothing else.
 */
export const PLATFORM_ORIGINS = [DASHBOARD_BASE_URL] as const;

/** The `applicationId` demo-host initialises the widget with. */
export const E2E_APPLICATION_ID = "e2e-application";

/**
 * A second application, registered with **no** browser origins — the state every
 * integration starts in (Milestone 42: "integrations predating this milestone
 * read back as `[]`, the closed state").
 *
 * This is how `widget-cors.spec.ts` obtains a genuine, browser-enforced refusal
 * with no per-test state in the stub and no second host name: the widget is
 * re-initialised through its own public `init` API for this application, the
 * preflight for its route carries no `Access-Control-Allow-Origin`, and Chromium
 * blocks the send.
 *
 * Reaching for a different *host name* was tried first and abandoned:
 * `http://127.0.0.1:3101` is a foreign origin to the browser, but it is also a
 * foreign origin to `next dev`, which blocks cross-origin requests to its own
 * dev resources — the page never finishes booting, so there is no widget to
 * refuse. That is a dev-server property and says nothing about the product, and
 * working around it would have meant adding `allowedDevOrigins` to demo-host's
 * `next.config.mjs`: an application change made solely to let a test run.
 *
 * The rule this exercises is also the sharper one. Origins are per *integration*,
 * consulted only on that integration's own route shape, so one customer's
 * registered origin must not unlock another's chat endpoint.
 */
export const UNREGISTERED_APPLICATION_ID = "unregistered-application";

/**
 * Widget origins — the per-integration `allowedOrigins` half. Consulted only on
 * the `/api/chat/applications/:applicationId/…` route shape, exactly as
 * `resolveWidgetApplicationId` scopes it, so an origin registered here can never
 * unlock the platform surface.
 */
export const WIDGET_ORIGINS: Record<string, readonly string[]> = {
  [E2E_APPLICATION_ID]: [DEMO_HOST_BASE_URL]
};

/**
 * Fixture tokens. **The stub verifies no signature and decodes nothing** — it is
 * not an authenticator and must never grow into one. These exist so the specs
 * can assert the exact string that arrived in the `Authorization` header.
 */
export const DEMO_CUSTOMER_TOKEN = "e2e-customer-token";
export const DASHBOARD_DEV_TOKEN = "e2e-dashboard-token";

/**
 * Message prefixes the chat responder recognises.
 *
 * Keying failures off the message the user types keeps the stub **stateless**:
 * no control endpoint, no ordering between specs, and a spec that reads exactly
 * like the user action it performs. Anything else is answered normally.
 */
export const CHAT_TRIGGERS = {
  serverError: "e2e:fail-500",
  hostileRequestId: "e2e:hostile-request-id",
  malformed: "e2e:malformed",
  rateLimited: "e2e:fail-429"
} as const;

/**
 * The internal-looking text the 500 branch answers with.
 *
 * It is the shape Milestone 56 exists to contain — a backend exception's own
 * words — so the specs can assert it never reaches the customer's page.
 */
export const INTERNAL_ERROR_MESSAGE =
  "SQLSTATE[08006] could not connect to session store at 10.0.0.14:5432 (ChatSessionRepository.load)";

/**
 * An `X-Request-Id` no backend of ours would ever emit: over 128 characters, and
 * carrying spaces, quotes and markup. `logger.middleware.ts` bounds the id it
 * echoes to `[A-Za-z0-9_-]{1,128}`; a proxy, a WAF or a CDN error page is bound
 * by nothing, which is the case Milestone 57 closed.
 */
export const HOSTILE_REQUEST_ID = `not an id "quoted" <b>markup</b> ${"x".repeat(200)}`;

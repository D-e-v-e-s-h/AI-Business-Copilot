/**
 * DEVELOPMENT FIXTURE - NOT AN AUTHENTICATION SYSTEM.
 *
 * Architecture_Design.excalidraw, LOCAL DEVELOPMENT / DEMO FLOW:
 *
 *   Demo Host -> Simulated Customer Application -> Test User Session Fixture
 *     -> Mock Customer JWT -> tokenProvider() -> Embedded Widget
 *     -> Local Backend -> Firestore Emulator / Development Database
 *
 * and its accompanying note:
 *
 *   "The simulated login exists only inside demo-host to imitate the customer's
 *    existing authentication system. It is not part of Copilot's authentication
 *    system."
 *
 * So this file imitates what a *customer's* application would already have
 * done: authenticated somebody and issued them a token. It contains no login
 * form, no credential check, no password, no user store and no token signing.
 * There is nothing here to promote to production, and nothing here belongs in
 * `apps/dashboard`, `apps/widget` or `packages/*`.
 *
 * The token itself is read from the environment rather than generated, because
 * a real one has to be signed with the backend's own MAIN_APP_JWT_SECRET, and
 * neither the issuer nor the audience claim is defined anywhere in the
 * architecture - so none is invented here. Unset, the widget mounts and the
 * backend answers 401, which is the honest result.
 */

export interface TestSession {
  displayName: string;
  applicationId: string;
  apiBaseUrl: string;
  /** The customer-issued JWT, or null when none is configured. */
  token: string | null;
}

const DEFAULT_API_BASE_URL = "http://localhost:5000";
const DEFAULT_APPLICATION_ID = "local-dev-application";

export const testSession: TestSession = {
  displayName: "Simulated customer user",
  applicationId: process.env.NEXT_PUBLIC_DEMO_APPLICATION_ID ?? DEFAULT_APPLICATION_ID,
  apiBaseUrl: process.env.NEXT_PUBLIC_API_BASE_URL ?? DEFAULT_API_BASE_URL,
  token: process.env.NEXT_PUBLIC_DEMO_CUSTOMER_TOKEN ?? null
};

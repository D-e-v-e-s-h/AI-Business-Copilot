import { createApiClient, type ApiClient, type TokenProvider } from "@copilot/api-client";

import { apiBaseUrl } from "./env";

/**
 * Builds the dashboard's API client around a token supplied from outside.
 *
 * The dashboard is described on the canvas as consuming an *externally
 * authenticated* user context/token: the Copilot has no login of its own, and
 * this app deliberately contains no sign-in page, no credential form and no
 * token storage. Where the host environment gets its token from is the host's
 * concern; all this app does is ask for it before each request.
 */
export const createDashboardApiClient = (tokenProvider: TokenProvider): ApiClient =>
  createApiClient({
    baseUrl: apiBaseUrl,
    tokenProvider
  });

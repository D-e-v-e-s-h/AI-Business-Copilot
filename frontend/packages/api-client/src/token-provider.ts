/**
 * AUTHENTICATION MODEL (Architecture_Design.excalidraw):
 *
 *   The Copilot does not provide login or signup. Authentication is owned by
 *   the customer's main application, which authenticates users, manages
 *   login/signup/passwords, and issues JWT/Bearer tokens. The Copilot receives
 *   an externally issued JWT, validates it, extracts user/company/role, and
 *   applies RBAC.
 *
 * This module is the whole of the frontend's involvement in authentication: an
 * abstraction that asks its host for the current token. It never obtains,
 * refreshes, stores or decodes one, and there is deliberately no login flow,
 * no credential handling and no token persistence anywhere in this package.
 */

/**
 * Supplied by whoever embeds the client - the customer application for the
 * widget, the hosting environment for the dashboard. Called before every
 * request rather than once at construction, so a host that rotates or refreshes
 * its own token needs no cooperation from us.
 *
 * Returning `null` means "no authenticated user right now": the request is sent
 * without an Authorization header and the backend answers 401. That is a truer
 * outcome than inventing a token or silently suppressing the call.
 */
export type TokenProvider = () => Promise<string | null> | string | null;

/**
 * A `TokenProvider` that refuses rather than pretends. Used as the default so
 * that a client constructed without one fails loudly at the first request with
 * a message naming the cause, instead of quietly sending anonymous traffic.
 */
export const unconfiguredTokenProvider: TokenProvider = () => {
  throw new Error(
    "No tokenProvider configured. The AI Business Copilot has no login of its own: " +
      "the host application must supply the externally issued JWT."
  );
};

export const resolveToken = async (tokenProvider: TokenProvider): Promise<string | null> => {
  const token = await tokenProvider();

  if (token === null || token === undefined) {
    return null;
  }

  if (typeof token !== "string" || token.trim() === "") {
    throw new Error("tokenProvider must resolve to a non-empty string or null.");
  }

  return token;
};

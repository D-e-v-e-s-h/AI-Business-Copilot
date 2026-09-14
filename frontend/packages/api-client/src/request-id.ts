/**
 * The backend accepts an inbound `X-Request-Id` only when it matches
 * `[A-Za-z0-9_-]{1,128}`; anything else is replaced with a fresh id on the
 * server, which correlates nothing for the caller. A UUID satisfies that
 * pattern, so we send one and the same id comes back on the response.
 */

const MAX_REQUEST_ID_LENGTH = 128;
const REQUEST_ID_PATTERN = new RegExp(`^[A-Za-z0-9_-]{1,${MAX_REQUEST_ID_LENGTH}}$`);

export const isValidRequestId = (value: string): boolean => REQUEST_ID_PATTERN.test(value);

/**
 * `crypto.randomUUID` is unavailable on insecure origins in some browsers, so
 * there is a fallback - it only has to be unique enough to correlate one log
 * line with one response, not to be cryptographically strong.
 */
export const createRequestId = (): string => {
  const cryptoApi = globalThis.crypto as Crypto | undefined;

  if (cryptoApi !== undefined && typeof cryptoApi.randomUUID === "function") {
    return cryptoApi.randomUUID();
  }

  const random = Math.random().toString(36).slice(2, 12);
  return `req-${Date.now().toString(36)}-${random}`;
};

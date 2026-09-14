/**
 * Browser origin policy for `integrations.allowedOrigins`
 * (Architecture_Design.excalidraw, Collection 1 and "CORS/ORIGIN POLICY").
 *
 * A browser `Origin` header is a *serialized origin* — scheme, host and port,
 * and nothing else. It is compared byte-for-byte, so a stored value carrying a
 * path, a trailing slash, a credential or different casing would never match
 * anything a browser sends: the customer would register an origin, see it
 * silently fail, and have no way to tell why. Validation therefore rejects
 * those forms rather than quietly repairing them.
 *
 * Deliberately *not* reusing `outbound-address.service.ts`. That service governs
 * URLs this process connects **out** to, where a private or loopback address is
 * an SSRF vector; these values are never dialled. They are compared against a
 * header, and `http://localhost:3000` is a legitimate development origin. The
 * two policies look similar and mean opposite things, so they stay separate.
 *
 * Note this is a matching rule, not an authentication boundary: CORS is enforced
 * by the browser, and a non-browser client can send any Origin it likes. The
 * JWT remains the only thing that authorises a request.
 */

export const ALLOWED_ORIGIN_PROTOCOLS = ["https:", "http:"] as const;

export const MAX_ALLOWED_ORIGINS = 20;

export const MAX_ORIGIN_LENGTH = 253;

export const ORIGIN_POLICY_MESSAGE =
  "Each origin must be a scheme://host[:port] value with no path, query, fragment or credentials.";

/**
 * `"null"` is what a browser sends from a sandboxed iframe, a `file://` page or
 * a redirected cross-origin request. Reflecting it would hand every such
 * context the same access, so it is refused as a stored value.
 */
const OPAQUE_ORIGIN = "null";

/**
 * Returns an error message when `value` is not a usable browser origin, or
 * `null` when it is. Mirrors `findOutboundUrlError`'s shape so both can be
 * dropped into a Zod `superRefine` the same way.
 */
export const findOriginError = (value: string): string | null => {
  if (value.length > MAX_ORIGIN_LENGTH) {
    return `Each origin must be ${MAX_ORIGIN_LENGTH} characters or fewer.`;
  }

  if (value === OPAQUE_ORIGIN) {
    return 'The opaque origin "null" cannot be allow-listed.';
  }

  let url: URL;

  try {
    url = new URL(value);
  } catch {
    return ORIGIN_POLICY_MESSAGE;
  }

  if (!(ALLOWED_ORIGIN_PROTOCOLS as readonly string[]).includes(url.protocol)) {
    return "Each origin must use http or https.";
  }

  if (url.username !== "" || url.password !== "") {
    return ORIGIN_POLICY_MESSAGE;
  }

  if (url.hostname === "") {
    return ORIGIN_POLICY_MESSAGE;
  }

  if (url.search !== "" || url.hash !== "") {
    return ORIGIN_POLICY_MESSAGE;
  }

  // `new URL("https://x.test")` normalises the path to "/", so the only
  // acceptable values are "" and "/"; anything else is a real path segment.
  if (url.pathname !== "" && url.pathname !== "/") {
    return ORIGIN_POLICY_MESSAGE;
  }

  // The serialized origin is what a browser actually sends. If the input does
  // not round-trip to it, accepting the input would store something that can
  // never match — e.g. "https://Example.test/" serialises to
  // "https://example.test".
  if (url.origin !== value) {
    return `Use the exact origin "${url.origin}".`;
  }

  return null;
};

/**
 * Normalises a list for storage: trims, drops blanks, and removes duplicates
 * while preserving the order the customer entered. Invalid values are the
 * validation layer's problem and are passed through untouched, so a bad value
 * is reported rather than silently dropped.
 */
export const normaliseAllowedOrigins = (origins: readonly string[]): string[] => {
  const seen = new Set<string>();
  const result: string[] = [];

  for (const origin of origins) {
    const trimmed = origin.trim();

    if (trimmed === "" || seen.has(trimmed)) {
      continue;
    }

    seen.add(trimmed);
    result.push(trimmed);
  }

  return result;
};

/**
 * Exact, case-sensitive membership. No wildcard, no subdomain matching and no
 * prefix comparison: `https://evil.test.attacker.example` starts with
 * `https://evil.test`, and a prefix check is how that becomes an allowed origin.
 */
export const isOriginAllowed = (origin: string, allowedOrigins: readonly string[]): boolean =>
  allowedOrigins.includes(origin);

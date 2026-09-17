/**
 * `redirectPath` safety.
 *
 * The value is a frontend route chosen by the backend. Today exactly one
 * trigger supplies a non-null one - Report Generated carries `/reports`, the
 * single destination the architecture defines - and every other notification
 * carries `null`. `null` means "not linkable"; it is never a default, and a
 * notification without a safe path renders with no link at all rather than a
 * dead one.
 *
 * What this function rejects, and why each rule is here rather than implied by
 * another:
 *
 *   - `//evil.com` is **protocol-relative**. It starts with a slash and looks
 *     relative, but a browser resolves it as an absolute URL on another origin.
 *   - A backslash is normalised to a forward slash by browsers, so `/\evil.com`
 *     is `//evil.com` by the time it is resolved. Backslashes are refused
 *     anywhere in the value, not only at the front.
 *   - Whitespace and control characters are stripped or ignored during URL
 *     parsing, so `/` + tab + `/evil.com` collapses into the protocol-relative
 *     form above after the leading-slash check has already passed.
 *   - Anything not starting with `/` is refused, which is what closes off every
 *     `scheme:` form - `javascript:`, `data:`, `http:` - without this function
 *     having to enumerate schemes it would inevitably enumerate incompletely.
 *
 * What this function deliberately does **not** do is check the path against the
 * dashboard's own routes. A whitelist would silently swallow a destination a
 * later backend milestone starts sending, and "is this route mounted" is a
 * different question from "is this safe to navigate to" - Next.js answers the
 * first one with a 404, which is the honest outcome. Rejecting unsafe *shapes*
 * is the whole job here.
 */

/** Control characters and every form of whitespace, which URL parsing removes. */
const UNSAFE_CHARACTERS = /[\s\u0000-\u001F\u007F]/;

/**
 * Returns the path when it is a safe same-origin relative path, and `null` when
 * it is not - including for `null` itself, so a caller has one thing to check.
 */
export const toSafeRedirectPath = (redirectPath: string | null): string | null => {
  if (redirectPath === null || redirectPath === "") {
    return null;
  }

  if (UNSAFE_CHARACTERS.test(redirectPath) || redirectPath.includes("\\")) {
    return null;
  }

  // Exactly one leading slash: relative to this origin, and not the
  // protocol-relative form that escapes it.
  if (!redirectPath.startsWith("/") || redirectPath.startsWith("//")) {
    return null;
  }

  return redirectPath;
};

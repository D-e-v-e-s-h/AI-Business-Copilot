"use client";

import { Button, tokens } from "@copilot/ui";

/**
 * What the dashboard shows when a route segment failed to render (Milestone 58).
 *
 * The UI lives here rather than in `app/**\/error.tsx` for the reason every
 * `page.tsx` in this app is thin: files under `app/` are route conventions, and
 * a component that is only reachable through Next's router is a component this
 * workspace's Vitest suite cannot mount. `error.tsx` and `global-error.tsx`
 * delegate to this, and this is what the tests drive.
 *
 * **IT NEVER RENDERS `error.message` OR `error.stack`.** That is stricter than
 * the dashboard's own `describeChatError`, which returns `error.message` for an
 * unmapped code, and the difference is deliberate. Those are *API* errors whose
 * text a backend handler wrote for a person to read. A render crash carries a
 * JavaScript internal — "Cannot read properties of undefined (reading 'map')",
 * a component path, a minified frame — which tells an operator nothing they can
 * act on and may quote a value from the data that broke it. Next also seals only
 * half of that gap: it replaces the message for errors thrown on the *server*
 * with a generic one in production, but an error thrown in a Client Component
 * reaches this props object with its real message intact.
 *
 * `digest` is what replaces it: the hash Next generates for the thrown error, and
 * the handle that matches it to the server-side log. Same shape as the widget's
 * `Reference:` line and the `X-Request-Id` the API client bounds — a correlation
 * id is safe to show precisely because it is an opaque identifier rather than
 * prose.
 */

export interface RouteErrorProps {
  /**
   * Accepted so the boundary's real contract is visible here, and read only for
   * `digest`. Typed as Next types it.
   */
  error: Error & { digest?: string };
  /**
   * Next's recovery function. `retry()` re-fetches and re-renders the segment;
   * `reset()` also exists but only clears the error state without re-fetching,
   * and this version's documentation says to prefer `retry`.
   *
   * This is the whole of the recovery on offer: no automatic retry, no backoff,
   * no attempt counting. The user decides when to try again.
   */
  retry: () => void;
  /** Softens the heading for `global-error`, which replaces the whole document. */
  heading?: string;
}

export const ROUTE_ERROR_MESSAGE =
  "Something went wrong while displaying this page. Trying again usually resolves it.";

export const RouteError = ({ error, retry, heading = "This page could not be displayed" }: RouteErrorProps) => (
  <section
    role="alert"
    style={{
      display: "flex",
      flexDirection: "column",
      alignItems: "flex-start",
      gap: tokens.space(3),
      maxWidth: "48rem",
      padding: tokens.space(6),
      background: tokens.color.surface,
      border: `1px solid ${tokens.color.border}`,
      borderRadius: tokens.radius.lg,
      fontFamily: tokens.font.family
    }}
  >
    <h1 style={{ margin: 0, fontSize: tokens.font.size.lg, fontWeight: 600, color: tokens.color.text }}>{heading}</h1>

    <p style={{ margin: 0, fontSize: tokens.font.size.md, lineHeight: 1.5, color: tokens.color.textMuted }}>
      {ROUTE_ERROR_MESSAGE}
    </p>

    {/*
      * Rendered only when Next produced one. An empty "Reference:" line would be
      * worse than none: it invites an operator to quote something that does not
      * exist.
      */}
    {error.digest !== undefined && error.digest !== "" ? (
      <p style={{ margin: 0, fontSize: tokens.font.size.sm, color: tokens.color.textMuted }}>
        Reference: {error.digest}
      </p>
    ) : null}

    <Button
      variant="primary"
      onClick={() => {
        retry();
      }}
    >
      Try again
    </Button>
  </section>
);

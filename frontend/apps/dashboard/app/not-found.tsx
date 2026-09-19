import Link from "next/link";
import { tokens } from "@copilot/ui";

/**
 * The 404 page (Milestone 58).
 *
 * **Kept because it was verified reachable, not because the convention exists.**
 * This version's documentation ties `not-found.js` to the `notFound()` function —
 * which this app calls nowhere — and routes unmatched URLs to the experimental,
 * config-gated `global-not-found.js`, so the file looked like it might be dead
 * code. It is not: built and served, a request to an unmatched path under this
 * root layout answers `404` and renders this component. No `notFound()` call was
 * added to make it active.
 *
 * It renders **inside** the root layout, so `AppProviders` and `globals.css` both
 * apply — unlike `global-error.tsx`, which replaces the document. The only reason
 * it is styled inline is that every component in this workspace is.
 *
 * A Server Component: there is no state, no event and nothing to recover from. A
 * 404 is not an error, so there is no `retry`, no reference id and no `role="alert"`
 * — the reader asked for something that does not exist, which is an answer rather
 * than a failure.
 */
const NotFound = () => (
  <section
    style={{
      display: "flex",
      flexDirection: "column",
      alignItems: "flex-start",
      gap: tokens.space(3),
      maxWidth: "48rem",
      padding: tokens.space(6),
      fontFamily: tokens.font.family
    }}
  >
    <h1 style={{ margin: 0, fontSize: tokens.font.size.lg, fontWeight: 600, color: tokens.color.text }}>
      Page not found
    </h1>

    <p style={{ margin: 0, fontSize: tokens.font.size.md, lineHeight: 1.5, color: tokens.color.textMuted }}>
      That page does not exist. It may have been moved, or the address may be mistyped.
    </p>

    <Link
      href="/dashboard"
      style={{
        color: tokens.color.primary,
        fontSize: tokens.font.size.md,
        textDecoration: "underline"
      }}
    >
      Go to the dashboard
    </Link>
  </section>
);

export default NotFound;

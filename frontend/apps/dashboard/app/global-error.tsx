"use client";

import { tokens } from "@copilot/ui";

import { RouteError } from "../components/route-error";

/**
 * The last boundary (Milestone 58): a failure in the root layout itself, which
 * `(dashboard)/error.tsx` sits below and cannot catch.
 *
 * Two constraints from this Next version's documentation shape the file:
 *
 * 1. **It replaces the root layout**, so it must render its own `<html>` and
 *    `<body>`. Nothing from `RootLayout` is present — including `AppProviders`,
 *    which is why nothing here may use React Query, the toast context or the
 *    token provider. `RouteError` uses none of them.
 * 2. **`globals.css` does not reach it.** The document is rendered outside the
 *    app's stylesheet, so the page background and font are set inline from
 *    `tokens.ts`. That is not a workaround here — every component in this
 *    workspace is inline-styled from the same token file, precisely so it also
 *    works inside the widget's Shadow DOM, where no stylesheet reaches either.
 *
 * `metadata` cannot be exported from a Client Component, so the tab title is set
 * with React's own `<title>`, which the docs name as the alternative.
 */
const GlobalError = ({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) => (
  <html lang="en">
    <body
      style={{
        margin: 0,
        minHeight: "100vh",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: tokens.space(6),
        background: tokens.color.background,
        color: tokens.color.text,
        fontFamily: tokens.font.family
      }}
    >
      <title>AI Business Copilot</title>
      <RouteError error={error} retry={retry} heading="The dashboard could not be displayed" />
    </body>
  </html>
);

export default GlobalError;

import Link from "next/link";
import { tokens } from "@copilot/ui";

import { toSafeRedirectPath } from "./redirect-path";

/**
 * The destination a notification points at, when it has a safe one.
 *
 * Renders nothing at all for `null` and for anything `toSafeRedirectPath`
 * refuses - not a disabled link, not a `#`, not the raw text. A notification
 * with no destination simply has no destination, and showing something
 * link-shaped that goes nowhere would be worse than showing nothing.
 */
export const RedirectLink = ({ redirectPath }: { redirectPath: string | null }) => {
  const href = toSafeRedirectPath(redirectPath);

  if (href === null) {
    return null;
  }

  return (
    <Link href={href} style={{ color: tokens.color.text, fontSize: tokens.font.size.md }}>
      {href}
    </Link>
  );
};

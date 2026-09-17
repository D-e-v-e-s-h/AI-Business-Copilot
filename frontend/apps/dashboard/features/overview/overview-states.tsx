"use client";

import { tokens } from "@copilot/ui";
import { ApiError } from "@copilot/api-client";

import { toErrorMessage } from "../../hooks/use-application-mutations";

/**
 * The states a tile can be in, and the rule for choosing one.
 *
 * The overview is the first page that reads six sections at once, so it is the
 * first page where one refused request must not decide what the other five
 * show. A Manager holds `integration:view` and `analytics:view` but not
 * `report-settings:view` or `activity-log:view`; an Employee holds neither of
 * the four. Both are legitimate readers, and both must get a page that works.
 *
 * Nothing here checks a permission before requesting. This dashboard does not
 * mirror the backend's permission vocabulary (the Milestone 48 rule): every
 * tile asks, the backend decides, and a 403 is reported as the answer it is -
 * not as a failure, and not by hiding the tile, which would leave a reader
 * unable to tell a missing permission from a missing feature.
 */

export const isForbidden = (error: unknown): boolean => error instanceof ApiError && error.status === 403;

export type TileState =
  | { kind: "loading" }
  | { kind: "error"; error: unknown }
  | { kind: "ready" };

/** The part of a query result this resolution needs; keeps it testable and hook-free. */
export interface TileQuery {
  isPending: boolean;
  error: unknown;
}

/**
 * One tile may rest on several queries - the applications tile runs five, all
 * gated on the same permission.
 *
 * A 403 on any of them replaces the tile, because they share a permission: if
 * one was refused, none of the others carries a number the reader could trust
 * as complete. Any other error replaces the tile only when *every* query failed;
 * while one still has an answer, the tile stays and the failed figures render as
 * "—" beside the ones that arrived. That is the partial state this page exists
 * to survive.
 */
export const resolveTileState = (queries: readonly TileQuery[]): TileState => {
  const refused = queries.find((query) => isForbidden(query.error));

  if (refused !== undefined) {
    return { kind: "error", error: refused.error };
  }

  const failed = queries.filter((query) => query.error !== null && query.error !== undefined);

  if (failed.length > 0 && failed.length === queries.length) {
    return { kind: "error", error: failed[0]?.error };
  }

  if (queries.every((query) => query.isPending)) {
    return { kind: "loading" };
  }

  return { kind: "ready" };
};

const noteStyle = {
  margin: 0,
  fontSize: tokens.font.size.md,
  color: tokens.color.textMuted
} as const;

export const TileNote = ({ children }: { children: string }) => <p style={noteStyle}>{children}</p>;

/**
 * The permission is named because "Forbidden" alone leaves a reader guessing
 * what to ask for. It is the exact string the route requires, so it can be
 * searched for in the Access Control permission matrix as written.
 */
export const TileAccessNote = ({ permission }: { permission: string }) => (
  <p style={noteStyle}>
    Requires the <code>{permission}</code> permission. An administrator can grant it under Access Control.
  </p>
);

/**
 * A 403 becomes the access note; everything else - a 429 from the post-auth
 * rate limit, a timeout, an unreachable backend - reports the message that came
 * back, which already says what went wrong.
 */
export const TileError = ({ error, permission }: { error: unknown; permission: string }) =>
  isForbidden(error) ? <TileAccessNote permission={permission} /> : <TileNote>{toErrorMessage(error)}</TileNote>;

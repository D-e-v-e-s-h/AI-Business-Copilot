import { z } from "zod";

/**
 * The two bulk rows — `PATCH /api/notifications/read-all` and
 * `DELETE /api/notifications` — take no parameters at all: their entire scope is
 * "the logged-in user", which comes from the token.
 *
 * Validating that explicitly rather than skipping validation applies Chapter 9's
 * "unknown fields must be rejected" to endpoints whose contract is *nothing*, so
 * `?userId=someone-else` on a clear-all is a 400 rather than a silently ignored
 * parameter that a caller could reasonably believe had taken effect. It also
 * keeps every route on this router `requirePermission → validateRequest →
 * controller`, the ordering the Milestone 17 route audit asserts.
 */
export const noQueryParametersSchema = z.object({}).strict();

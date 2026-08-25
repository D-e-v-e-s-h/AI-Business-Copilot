import { z } from "zod";

/**
 * `GET /api/access-control/permissions` takes no query parameters — the
 * vocabulary is a fixed, short, frozen list, so there is nothing to page,
 * filter or sort.
 *
 * Validating that explicitly (rather than omitting `validateRequest`) means a
 * stray parameter is a 400 rather than being silently ignored, and keeps every
 * route in the application `requirePermission → validateRequest → controller` —
 * the ordering the Milestone 17 route audit asserts. The Milestone 21 bulk
 * notification rows established this shape.
 */
export const noQueryParametersSchema = z.object({}).strict();

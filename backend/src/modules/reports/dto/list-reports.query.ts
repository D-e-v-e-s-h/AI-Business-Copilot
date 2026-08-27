import { z } from "zod";

/**
 * The frozen `GET /api/reports` query contract, Architecture_Design.excalidraw:
 *
 *   - page  — page number
 *   - limit — maximum reports per page
 *   - applicationId — optional application filter
 *   - from / to — optional report-date bounds (YYYY-MM-DD)
 *   - "companyId is derived from the authenticated user and is never supplied
 *     by the client."
 *
 * `.strict()` (Chapter 9) is what enforces that last line: `?companyId=other`
 * is an unknown key and returns a 400 naming it, rather than being silently
 * ignored. The controller reads `companyId` from `req.user` regardless, so
 * strictness is defence in depth rather than the isolation itself.
 *
 * `page`/`limit` bounds match `listActivityLogsQuerySchema` — one pagination
 * contract across the API, not a per-module dialect.
 */
export const listReportsQuerySchema = z
  .object({
    applicationId: z.string().trim().min(1, "applicationId must not be empty").optional(),
    from: z.string().date("from must be a valid date (YYYY-MM-DD)").optional(),
    to: z.string().date("to must be a valid date (YYYY-MM-DD)").optional(),
    page: z.coerce.number().int().min(1, "page must be at least 1").default(1),
    limit: z.coerce.number().int().min(1, "limit must be at least 1").max(100, "limit must be at most 100").default(20)
  })
  .strict();

export type ListReportsQuery = z.infer<typeof listReportsQuerySchema>;

import { z } from "zod";

/**
 * Chapter 9 "Pagination" / Architecture_Design.excalidraw: "All list APIs will
 * use query-parameter pagination: ?page=1&limit=20". Identical bounds to the
 * Analytics list query, so every list API in the backend behaves the same way.
 *
 * `applicationId` is required, not optional: "One conversation belongs to
 * exactly one application", and a chat client is always looking at one
 * application at a time, so a listing that spanned applications would mix
 * unrelated histories into a single paginated result. The excalidraw defines no
 * query contract for this row and delegates the choice — "Each module will
 * define its own allowed query parameters using Zod" — so this is the module's
 * definition rather than an addition to the frozen API.
 */
export const listConversationsQuerySchema = z
  .object({
    applicationId: z.string().trim().min(1, "applicationId is required"),
    page: z.coerce.number().int().min(1, "page must be at least 1").default(1),
    limit: z.coerce.number().int().min(1, "limit must be at least 1").max(100, "limit must be at most 100").default(20)
  })
  .strict();

export type ListConversationsQuery = z.infer<typeof listConversationsQuerySchema>;

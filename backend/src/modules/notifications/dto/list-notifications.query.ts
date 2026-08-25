import { z } from "zod";

/**
 * `GET /api/notifications` query contract (Milestone 21 decision D7).
 *
 * The Excalidraw defines no query parameters for this row — unlike the ACTIVITY
 * LOGS APIs, which carry an explicit "Query Parameters" block — so Chapter 9
 * governs: the standard `?page=&limit=` pagination, plus whatever else the
 * module defines through Zod ("each module defines its own allowed query
 * parameters"). `isRead` is the one filter a notification list genuinely needs,
 * so a client can render read and unread separately without fetching every page.
 *
 * `.strict()` (Chapter 9) means an unknown query parameter is a 400 rather than
 * being silently ignored — including `userId` and `companyId`, which come from
 * the token and can therefore never be supplied by a client.
 *
 * `isRead` is an explicit `"true" | "false"` enum rather than `z.coerce.boolean()`:
 * coercion would silently read `?isRead=false` as `true` (a non-empty string),
 * which is exactly the kind of "filter that quietly did the opposite" this
 * schema exists to prevent.
 */
export const listNotificationsQuerySchema = z
  .object({
    isRead: z
      .enum(["true", "false"], { errorMap: () => ({ message: "isRead must be true or false" }) })
      .transform((value) => value === "true")
      .optional(),
    page: z.coerce.number().int().min(1, "page must be at least 1").default(1),
    limit: z.coerce.number().int().min(1, "limit must be at least 1").max(100, "limit must be at most 100").default(20)
  })
  .strict();

export type ListNotificationsQuery = z.infer<typeof listNotificationsQuerySchema>;

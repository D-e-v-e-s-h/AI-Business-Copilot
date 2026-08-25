import { z } from "zod";

/**
 * Chapter 9 "Pagination" — same page/limit contract as every other list API in
 * the backend. Page 1 is the *oldest* page: message history is returned
 * chronologically.
 */
export const listMessagesQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1, "page must be at least 1").default(1),
    limit: z.coerce.number().int().min(1, "limit must be at least 1").max(100, "limit must be at most 100").default(20)
  })
  .strict();

export type ListMessagesQuery = z.infer<typeof listMessagesQuerySchema>;

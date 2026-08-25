/**
 * The frozen query contract filters activity logs by calendar date
 * (`?from=2026-08-01&to=2026-08-10`, Architecture_Design.excalidraw), but the
 * stored field is `createdAt` — a full ISO-8601 UTC timestamp.
 *
 * Comparing the two directly would be wrong in one direction and only in one
 * direction, which is exactly the kind of bug that survives a casual review:
 * `"2026-08-10T11:45:00.000Z" >= "2026-08-01"` is correctly true, but
 * `"2026-08-10T11:45:00.000Z" <= "2026-08-10"` is **false**, so every log
 * written during the final day of the range would silently disappear from an
 * audit query. Expanding each bound to the instant it means keeps the range
 * inclusive of both whole days.
 *
 * Both bounds are UTC, matching `createdAt`, which is always produced by
 * `new Date().toISOString()`.
 */

export const startOfDayTimestamp = (date: string): string => `${date}T00:00:00.000Z`;

export const endOfDayTimestamp = (date: string): string => `${date}T23:59:59.999Z`;

export type CreatedAtRange = {
  fromTimestamp?: string;
  toTimestamp?: string;
};

/** Either bound may be absent; the filters are independent and combinable. */
export const toCreatedAtRange = (from?: string, to?: string): CreatedAtRange => ({
  ...(from ? { fromTimestamp: startOfDayTimestamp(from) } : {}),
  ...(to ? { toTimestamp: endOfDayTimestamp(to) } : {})
});

/**
 * `from` after `to` is a client mistake that would otherwise return an empty
 * page indistinguishable from "nothing happened" — the same reasoning, and the
 * same 400, as Milestone 13's analytics date range.
 */
export const isValidDateRange = (from?: string, to?: string): boolean => !from || !to || from <= to;

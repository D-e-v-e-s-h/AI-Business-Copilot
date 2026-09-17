import {
  ACTIVITY_ACTIONS,
  ACTIVITY_RESOURCES,
  type ActivityAction,
  type ActivityResource,
  type ListActivityLogsQuery
} from "@copilot/types";

/**
 * The filter state this section holds, and the pure functions that turn it into
 * the request the backend accepts.
 *
 * Exported and free of React on purpose, the way Milestone 43's and Milestone
 * 49's helpers are: the dashboard app still has no test runner, so the rules
 * worth being sure of are kept where they can be read and exercised on their
 * own rather than through a component.
 *
 * `""` is this file's word for "no filter" - it is what an empty text input and
 * an unselected `<select>` both produce - and it never leaves here. `toListQuery`
 * drops it, because the backend's DTO is `.strict()` and rejects `userId=` and
 * `from=` rather than reading them as absent.
 */

export interface ActivityLogFilters {
  /** Free text: there is no users endpoint to populate a picker, and none is invented. */
  userId: string;
  action: ActivityAction | "";
  resource: ActivityResource | "";
  /** `YYYY-MM-DD`, as produced by an `<input type="date">`. */
  from: string;
  to: string;
}

export const EMPTY_FILTERS: ActivityLogFilters = {
  userId: "",
  action: "",
  resource: "",
  from: "",
  to: ""
};

/**
 * The two vocabularies are the backend's own closed enums, so a `<select>`
 * rendered from them can never offer a value its DTO would reject. These guards
 * exist because a change event hands back a bare `string`.
 */
export const isActivityAction = (value: string): value is ActivityAction =>
  (ACTIVITY_ACTIONS as readonly string[]).includes(value);

export const isActivityResource = (value: string): value is ActivityResource =>
  (ACTIVITY_RESOURCES as readonly string[]).includes(value);

/**
 * The same rule the backend's use case applies (`!from || !to || from <= to`),
 * checked here so an inverted range is reported on the field the reader is
 * looking at rather than as a toast after a round trip.
 *
 * It does not replace the backend's check and cannot: the backend answers 400
 * `VALIDATION_ERROR` with `query.from` whatever any client believes, and that
 * answer still surfaces through the error card. Comparing the strings directly
 * is correct for `YYYY-MM-DD` and is what the backend does too - both bounds are
 * fixed-width, zero-padded and ordered lexicographically.
 */
export const isValidDateRange = (from: string, to: string): boolean => from === "" || to === "" || from <= to;

export const RANGE_ERROR_MESSAGE = "From must be the same day as To or earlier.";

/** Whether anything is narrowing the listing - which is what makes an empty result worth explaining. */
export const hasActiveFilters = (filters: ActivityLogFilters): boolean =>
  filters.userId.trim() !== "" ||
  filters.action !== "" ||
  filters.resource !== "" ||
  filters.from !== "" ||
  filters.to !== "";

/**
 * The request, with every unset filter omitted entirely rather than sent empty.
 *
 * `userId` is trimmed because the backend trims it too and then requires at
 * least one character: a value of spaces would arrive as a 400 rather than as
 * the "no filter" the reader meant by clearing the field.
 *
 * No `companyId` is ever added. The backend takes it from the verified token,
 * and its strict DTO would reject one.
 */
export const toListQuery = (filters: ActivityLogFilters, page: number, limit: number): ListActivityLogsQuery => {
  const userId = filters.userId.trim();

  return {
    ...(userId === "" ? {} : { userId }),
    ...(filters.action === "" ? {} : { action: filters.action }),
    ...(filters.resource === "" ? {} : { resource: filters.resource }),
    ...(filters.from === "" ? {} : { from: filters.from }),
    ...(filters.to === "" ? {} : { to: filters.to }),
    page,
    limit
  };
};

/**
 * Filter-aware, because "nothing has happened yet" over a filtered listing is
 * simply false and sends the reader looking for a bug.
 */
export const emptyMessageFor = (filters: ActivityLogFilters): string =>
  hasActiveFilters(filters)
    ? "No activity matches these filters."
    : "No activity has been recorded for your company yet. Logs are written as operations succeed - an application created, tools generated, a report produced.";

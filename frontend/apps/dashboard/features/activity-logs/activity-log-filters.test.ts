import { describe, expect, it } from "vitest";

import {
  EMPTY_FILTERS,
  emptyMessageFor,
  hasActiveFilters,
  isActivityAction,
  isActivityResource,
  isValidDateRange,
  toListQuery,
  type ActivityLogFilters
} from "./activity-log-filters";

/**
 * Milestone 50 exported these pure and left them untested; this is that test.
 *
 * The rule under all of it is the backend's `.strict()` DTO: an unset filter has
 * to be *absent* from the request, because `userId=` and `from=` are 400s rather
 * than "no filter".
 */

const filters = (overrides: Partial<ActivityLogFilters> = {}): ActivityLogFilters => ({
  ...EMPTY_FILTERS,
  ...overrides
});

describe("toListQuery", () => {
  it("sends only page and limit when nothing is filtered", () => {
    expect(toListQuery(EMPTY_FILTERS, 1, 20)).toEqual({ page: 1, limit: 20 });
  });

  it("omits each unset filter rather than sending it empty", () => {
    const query = toListQuery(filters({ action: "CREATE" }), 2, 20);

    expect(query).toEqual({ action: "CREATE", page: 2, limit: 20 });
    expect(query).not.toHaveProperty("userId");
    expect(query).not.toHaveProperty("from");
    expect(query).not.toHaveProperty("to");
    expect(query).not.toHaveProperty("resource");
  });

  it("trims userId, because the backend trims then requires one character", () => {
    expect(toListQuery(filters({ userId: "  usr_001  " }), 1, 20)).toMatchObject({ userId: "usr_001" });
  });

  it("treats a whitespace-only userId as no filter at all", () => {
    // Sent as-is it would arrive as a 400, not as the "cleared" the reader meant.
    expect(toListQuery(filters({ userId: "   " }), 1, 20)).not.toHaveProperty("userId");
  });

  it("carries every filter when all five are set", () => {
    const query = toListQuery(
      filters({
        userId: "usr_001",
        action: "GENERATE",
        resource: "TOOL",
        from: "2026-01-01",
        to: "2026-01-31"
      }),
      3,
      50
    );

    expect(query).toEqual({
      userId: "usr_001",
      action: "GENERATE",
      resource: "TOOL",
      from: "2026-01-01",
      to: "2026-01-31",
      page: 3,
      limit: 50
    });
  });

  it("never adds a companyId — scope is the backend's, from the verified token", () => {
    expect(toListQuery(filters({ userId: "usr_001" }), 1, 20)).not.toHaveProperty("companyId");
  });
});

describe("isValidDateRange", () => {
  it("accepts a range with either bound unset", () => {
    expect(isValidDateRange("", "")).toBe(true);
    expect(isValidDateRange("2026-03-01", "")).toBe(true);
    expect(isValidDateRange("", "2026-03-01")).toBe(true);
  });

  it("accepts an ordered range and the same day at both ends", () => {
    expect(isValidDateRange("2026-03-01", "2026-03-02")).toBe(true);
    expect(isValidDateRange("2026-03-01", "2026-03-01")).toBe(true);
  });

  it("refuses an inverted range", () => {
    expect(isValidDateRange("2026-03-02", "2026-03-01")).toBe(false);
  });

  it("orders across month and year boundaries, which is why the strings compare directly", () => {
    expect(isValidDateRange("2026-09-30", "2026-10-01")).toBe(true);
    expect(isValidDateRange("2026-12-31", "2027-01-01")).toBe(true);
    expect(isValidDateRange("2027-01-01", "2026-12-31")).toBe(false);
  });
});

describe("the closed vocabularies", () => {
  it("accepts every value the backend's enums define", () => {
    expect(isActivityAction("CREATE")).toBe(true);
    expect(isActivityAction("DEACTIVATE")).toBe(true);
    expect(isActivityResource("REPORT_SETTINGS")).toBe(true);
  });

  it("refuses anything outside them, including the empty 'any' option", () => {
    expect(isActivityAction("")).toBe(false);
    expect(isActivityAction("DELETE")).toBe(false);
    expect(isActivityResource("")).toBe(false);
    expect(isActivityResource("USER")).toBe(false);
  });
});

describe("hasActiveFilters", () => {
  it("is false for the empty filters", () => {
    expect(hasActiveFilters(EMPTY_FILTERS)).toBe(false);
  });

  it("is false for a userId of spaces, matching what toListQuery would send", () => {
    expect(hasActiveFilters(filters({ userId: "   " }))).toBe(false);
  });

  it("is true for any one filter", () => {
    expect(hasActiveFilters(filters({ userId: "usr_001" }))).toBe(true);
    expect(hasActiveFilters(filters({ action: "CREATE" }))).toBe(true);
    expect(hasActiveFilters(filters({ resource: "REPORT" }))).toBe(true);
    expect(hasActiveFilters(filters({ from: "2026-01-01" }))).toBe(true);
    expect(hasActiveFilters(filters({ to: "2026-01-01" }))).toBe(true);
  });
});

describe("emptyMessageFor", () => {
  it("blames the filters when there are filters to blame", () => {
    expect(emptyMessageFor(filters({ action: "CREATE" }))).toBe("No activity matches these filters.");
  });

  it("explains an unfiltered empty listing instead", () => {
    expect(emptyMessageFor(EMPTY_FILTERS)).toContain("No activity has been recorded");
  });
});

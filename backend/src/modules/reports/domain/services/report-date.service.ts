const REPORT_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * A report date must be a real calendar date written as YYYY-MM-DD.
 *
 * Pure domain logic with no Zod and no HTTP concern: report generation is
 * invoked internally, but the date is written to `Analytics.date`, which the
 * Milestone 13 read APIs range-filter by plain string comparison. A malformed
 * value would silently fall outside every `from`/`to` window, so it is rejected
 * before it can reach persistence.
 *
 * The round-trip through `Date.UTC` is what rejects dates that match the
 * pattern but do not exist — `2026-02-30` and `2026-13-01` both roll over into
 * a different day, month, or year, so the parts no longer match.
 */
export const isValidReportDate = (date: string): boolean => {
  const match = REPORT_DATE_PATTERN.exec(date);

  if (!match) {
    return false;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  const candidate = new Date(Date.UTC(year, month - 1, day));

  return (
    candidate.getUTCFullYear() === year && candidate.getUTCMonth() === month - 1 && candidate.getUTCDate() === day
  );
};

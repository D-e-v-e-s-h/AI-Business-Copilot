import type { ReportSettings } from "../../../report-settings/domain/entities/report-settings.entity.js";

const REPORT_TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;

const MINUTES_PER_HOUR = 60;

/** A wall-clock moment as observed inside one report setting's own timezone. */
export interface ZonedMoment {
  /** YYYY-MM-DD local calendar date. */
  date: string;
  /** Minutes elapsed since local midnight. */
  minutesOfDay: number;
}

/**
 * Resolves the local calendar date and time-of-day in an IANA timezone, using
 * the runtime's own timezone database — the same source the report-settings DTO
 * validates `timezone` against, so no timezone table is invented here and no
 * offset arithmetic (which would silently mishandle DST) is performed.
 *
 * Returns null for a timezone the runtime does not know or an invalid date,
 * rather than throwing: an unusable configuration must make one report setting
 * not-due, never break a scheduler scan covering every tenant.
 */
export const resolveZonedMoment = (timezone: string, now: Date): ZonedMoment | null => {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23"
    }).formatToParts(now);

    const read = (type: Intl.DateTimeFormatPartTypes): string | undefined =>
      parts.find((part) => part.type === type)?.value;

    const year = read("year");
    const month = read("month");
    const day = read("day");
    const hour = read("hour");
    const minute = read("minute");

    if (!year || !month || !day || !hour || !minute) {
      return null;
    }

    return {
      date: `${year}-${month}-${day}`,
      minutesOfDay: Number(hour) * MINUTES_PER_HOUR + Number(minute)
    };
  } catch {
    return null;
  }
};

/** Minutes since midnight for a 24-hour "HH:MM" value, or null if malformed. */
export const parseReportTime = (reportTime: string): number | null => {
  const match = REPORT_TIME_PATTERN.exec(reportTime);

  if (!match) {
    return null;
  }

  return Number(match[1]) * MINUTES_PER_HOUR + Number(match[2]);
};

export type ReportDueDecision = { due: true; reportDate: string } | { due: false; reason: string };

/**
 * True when the settings document was last written after today's scheduled
 * time, in the setting's own timezone — the schedule it now describes did not
 * yet exist when that time passed.
 *
 * This is what stops a report enabled at 22:00 with `reportTime` 08:00 from
 * retroactively producing that day's report: its next run is the following
 * local day at 08:00. A scheduler outage is unaffected, because being down
 * never rewrites `updatedAt`, so a genuinely missed report is still caught up
 * later that same local day.
 *
 * An unreadable `updatedAt` counts as "not changed today" rather than blocking
 * the report: the gate only suppresses a run when a same-day change after
 * `reportTime` can be positively established.
 */
const wasChangedAfterTodaysReportTime = (
  settings: ReportSettings,
  today: ZonedMoment,
  scheduledMinutes: number
): boolean => {
  const changed = resolveZonedMoment(settings.timezone, new Date(settings.updatedAt));

  if (!changed) {
    return false;
  }

  return changed.date === today.date && changed.minutesOfDay > scheduledMinutes;
};

/**
 * Decides whether a report setting is due, purely — no clock of its own, no
 * queue, no infrastructure. `now` is supplied by the caller so scheduling is
 * fully testable.
 *
 * DAILY is the only frequency the architecture defines, so "due" means: the
 * local time of day in the setting's configured timezone has reached
 * `reportTime`, and the report date is that same local calendar date. The
 * server's own timezone is never consulted.
 *
 * The comparison is "at or after reportTime" rather than an exact minute match
 * so a scheduler that was down at the configured minute still produces the
 * day's report on its next tick — but a setting only enabled or changed *after*
 * that time waits for its next occurrence instead of back-filling a report
 * nobody had scheduled yet. Running at most once per local date is guaranteed
 * by the deterministic job id (see buildReportJobId), not by this window.
 */
export const isReportDue = (settings: ReportSettings, now: Date): ReportDueDecision => {
  if (!settings.isEnabled) {
    return { due: false, reason: "Reporting is disabled for this application." };
  }

  // Defensive: the entity freezes REPORT_FREQUENCIES to DAILY, so a stored
  // document with anything else predates or bypasses that contract and has no
  // defined schedule to follow.
  if (settings.reportFrequency !== "DAILY") {
    return { due: false, reason: `Unsupported reportFrequency "${settings.reportFrequency}".` };
  }

  const moment = resolveZonedMoment(settings.timezone, now);

  if (!moment) {
    return { due: false, reason: `"${settings.timezone}" is not a usable timezone.` };
  }

  const scheduledMinutes = parseReportTime(settings.reportTime);

  if (scheduledMinutes === null) {
    return { due: false, reason: `"${settings.reportTime}" is not a valid 24-hour HH:MM reportTime.` };
  }

  if (moment.minutesOfDay < scheduledMinutes) {
    return { due: false, reason: `Not yet ${settings.reportTime} in ${settings.timezone}.` };
  }

  if (wasChangedAfterTodaysReportTime(settings, moment, scheduledMinutes)) {
    return {
      due: false,
      reason: `These report settings were changed after ${settings.reportTime} in ${settings.timezone}; the next run is the following day.`
    };
  }

  return { due: true, reportDate: moment.date };
};

import assert from "node:assert/strict";
import test from "node:test";

import type { ReportSettings } from "../src/modules/report-settings/domain/entities/report-settings.entity.js";
import {
  isReportDue,
  parseReportTime,
  resolveZonedMoment
} from "../src/modules/reports/domain/services/report-schedule.service.js";

const settings = (overrides: Partial<ReportSettings> = {}): ReportSettings => ({
  reportSettingId: "rs-1",
  companyId: "company-1",
  applicationId: "app-1",
  isEnabled: true,
  reportTime: "08:00",
  timezone: "Asia/Kolkata",
  reportFrequency: "DAILY",
  deliveryChannel: "WHATSAPP",
  deliveryDestination: "+919876543210",
  selectedSections: ["salesTrend"],
  sectionToolMapping: { salesTrend: "tool-1" },
  sectionFieldMapping: { salesTrend: { labelField: "month", valueField: "total_sales" } },
  createdAt: "2026-08-01T00:00:00.000Z",
  updatedAt: "2026-08-01T00:00:00.000Z",
  ...overrides
});

test("resolveZonedMoment reads the local date and time of day, not the server's", () => {
  // 2026-08-23T18:35:00Z is already 2026-08-24 in Kolkata (UTC+5:30).
  const now = new Date("2026-08-23T18:35:00.000Z");

  assert.deepEqual(resolveZonedMoment("UTC", now), { date: "2026-08-23", minutesOfDay: 18 * 60 + 35 });
  assert.deepEqual(resolveZonedMoment("Asia/Kolkata", now), { date: "2026-08-24", minutesOfDay: 5 });
  assert.deepEqual(resolveZonedMoment("America/New_York", now), { date: "2026-08-23", minutesOfDay: 14 * 60 + 35 });
});

test("resolveZonedMoment reports local midnight as minute zero", () => {
  assert.deepEqual(resolveZonedMoment("Asia/Kolkata", new Date("2026-08-23T18:30:00.000Z")), {
    date: "2026-08-24",
    minutesOfDay: 0
  });
});

test("resolveZonedMoment follows daylight saving transitions", () => {
  // New York is UTC-4 in July and UTC-5 in January.
  assert.deepEqual(resolveZonedMoment("America/New_York", new Date("2026-07-15T12:00:00.000Z")), {
    date: "2026-07-15",
    minutesOfDay: 8 * 60
  });
  assert.deepEqual(resolveZonedMoment("America/New_York", new Date("2026-01-15T12:00:00.000Z")), {
    date: "2026-01-15",
    minutesOfDay: 7 * 60
  });
});

test("resolveZonedMoment returns null for an unknown timezone or invalid date", () => {
  assert.equal(resolveZonedMoment("Not/AZone", new Date("2026-08-23T00:00:00.000Z")), null);
  assert.equal(resolveZonedMoment("", new Date("2026-08-23T00:00:00.000Z")), null);
  assert.equal(resolveZonedMoment("UTC", new Date("nonsense")), null);
});

test("parseReportTime converts HH:MM to minutes and rejects malformed values", () => {
  assert.equal(parseReportTime("00:00"), 0);
  assert.equal(parseReportTime("08:30"), 510);
  assert.equal(parseReportTime("23:59"), 1439);

  for (const value of ["24:00", "8:00", "08:60", "0800", "08:0", "", "abc", "08:00:00"]) {
    assert.equal(parseReportTime(value), null, `expected "${value}" to be rejected`);
  }
});

test("isReportDue - due once local time reaches reportTime, with the local date", () => {
  // 08:00 IST on 2026-08-23 is 2026-08-23T02:30:00Z.
  const decision = isReportDue(settings(), new Date("2026-08-23T02:30:00.000Z"));

  assert.deepEqual(decision, { due: true, reportDate: "2026-08-23" });
});

test("isReportDue - not due one minute before reportTime in the configured timezone", () => {
  const decision = isReportDue(settings(), new Date("2026-08-23T02:29:00.000Z"));

  assert.equal(decision.due, false);
});

test("isReportDue - stays due later in the same local day, so a missed tick still runs", () => {
  // 21:30 IST on 2026-08-23, long after the configured 08:00.
  const decision = isReportDue(settings(), new Date("2026-08-23T16:00:00.000Z"));

  assert.deepEqual(decision, { due: true, reportDate: "2026-08-23" });
});

test("isReportDue - the same instant is due for one timezone and not another", () => {
  const now = new Date("2026-08-23T02:30:00.000Z");

  assert.equal(isReportDue(settings({ timezone: "Asia/Kolkata" }), now).due, true);
  assert.equal(isReportDue(settings({ timezone: "UTC" }), now).due, false);
});

test("isReportDue - the report date is the local date, which can differ from the UTC date", () => {
  const kolkata = isReportDue(settings({ timezone: "Asia/Kolkata", reportTime: "00:30" }), new Date("2026-08-23T19:00:00.000Z"));
  const utc = isReportDue(settings({ timezone: "UTC", reportTime: "00:30" }), new Date("2026-08-23T19:00:00.000Z"));

  assert.deepEqual(kolkata, { due: true, reportDate: "2026-08-24" });
  assert.deepEqual(utc, { due: true, reportDate: "2026-08-23" });
});

test("isReportDue - a disabled report setting is never due", () => {
  const decision = isReportDue(settings({ isEnabled: false }), new Date("2026-08-23T16:00:00.000Z"));

  assert.equal(decision.due, false);
  assert.match(decision.due === false ? decision.reason : "", /disabled/i);
});

test("isReportDue - an unsupported reportFrequency is never due", () => {
  const decision = isReportDue(
    settings({ reportFrequency: "WEEKLY" as ReportSettings["reportFrequency"] }),
    new Date("2026-08-23T16:00:00.000Z")
  );

  assert.equal(decision.due, false);
  assert.match(decision.due === false ? decision.reason : "", /reportFrequency/);
});

test("isReportDue - DAILY is due every calendar day", () => {
  for (const day of ["2026-08-23", "2026-08-24", "2026-08-25"]) {
    const decision = isReportDue(settings({ timezone: "UTC" }), new Date(`${day}T09:00:00.000Z`));

    assert.deepEqual(decision, { due: true, reportDate: day });
  }
});

test("isReportDue - a report enabled after today's reportTime waits for the next day", () => {
  // 22:00 IST on 2026-08-23, with reportTime 08:00: the schedule did not exist
  // when 08:00 passed, so today's report is not back-filled.
  const now = new Date("2026-08-23T16:30:00.000Z");
  const decision = isReportDue(settings({ updatedAt: "2026-08-23T16:29:00.000Z" }), now);

  assert.equal(decision.due, false);
  assert.match(decision.due === false ? decision.reason : "", /changed after 08:00/);
});

test("isReportDue - that same setting is due at reportTime the following local day", () => {
  const settingEnabledLastNight = settings({ updatedAt: "2026-08-23T16:29:00.000Z" });

  // 08:00 IST on 2026-08-24.
  const decision = isReportDue(settingEnabledLastNight, new Date("2026-08-24T02:30:00.000Z"));

  assert.deepEqual(decision, { due: true, reportDate: "2026-08-24" });
});

test("isReportDue - a setting changed before today's reportTime is still due today", () => {
  // 07:00 IST, an hour before the 08:00 report time.
  const decision = isReportDue(
    settings({ updatedAt: "2026-08-23T01:30:00.000Z" }),
    new Date("2026-08-23T02:30:00.000Z")
  );

  assert.deepEqual(decision, { due: true, reportDate: "2026-08-23" });
});

test("isReportDue - a scheduler outage still catches up, because being down never changes updatedAt", () => {
  // Settings untouched for weeks; the scan only resumes at 21:30 local.
  const decision = isReportDue(settings({ updatedAt: "2026-08-01T00:00:00.000Z" }), new Date("2026-08-23T16:00:00.000Z"));

  assert.deepEqual(decision, { due: true, reportDate: "2026-08-23" });
});

test("isReportDue - the change gate is evaluated in the setting's timezone, not UTC", () => {
  // 2026-08-23T19:00Z is 00:30 on 2026-08-24 in Kolkata — a different local
  // day from the UTC one, and before that day's 08:00 report time.
  const decision = isReportDue(
    settings({ updatedAt: "2026-08-23T19:00:00.000Z" }),
    new Date("2026-08-24T02:30:00.000Z")
  );

  assert.deepEqual(decision, { due: true, reportDate: "2026-08-24" });
});

test("isReportDue - an unreadable updatedAt does not permanently block the report", () => {
  const decision = isReportDue(settings({ updatedAt: "not-a-timestamp" }), new Date("2026-08-23T02:30:00.000Z"));

  assert.deepEqual(decision, { due: true, reportDate: "2026-08-23" });
});

test("isReportDue - an unusable timezone or reportTime makes the setting not due rather than throwing", () => {
  const badZone = isReportDue(settings({ timezone: "Not/AZone" }), new Date("2026-08-23T16:00:00.000Z"));
  const badTime = isReportDue(settings({ reportTime: "8am" }), new Date("2026-08-23T16:00:00.000Z"));

  assert.equal(badZone.due, false);
  assert.match(badZone.due === false ? badZone.reason : "", /timezone/i);
  assert.equal(badTime.due, false);
  assert.match(badTime.due === false ? badTime.reason : "", /reportTime/);
});

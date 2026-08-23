/**
 * The queue payload for one scheduled report run.
 *
 * Identifiers only, by design: credentials, access tokens, raw API responses
 * and user information never enter the queue. Everything the worker needs is
 * re-resolved from Firestore/Redis at execution time through the same
 * tenant-scoped use cases a REST request would use, so a payload sitting in
 * Redis is worthless on its own.
 */
export interface ReportJobPayload {
  reportSettingId: string;
  companyId: string;
  applicationId: string;
  /** YYYY-MM-DD, resolved in the report setting's own timezone. */
  reportDate: string;
}

const REPORT_JOB_PAYLOAD_FIELDS = ["reportSettingId", "companyId", "applicationId", "reportDate"] as const;

/**
 * Deterministic job id: one report setting produces at most one job per report
 * date. BullMQ rejects a second job carrying an id that already exists, so this
 * is the whole duplicate-prevention mechanism — no extra bookkeeping collection
 * and no second persistence system.
 *
 * The id deliberately contains **no colon**. BullMQ rejects a custom id
 * containing ":" unless it happens to split into exactly three parts — a
 * legacy repeatable-job compatibility branch its source marks for removal in
 * the next breaking change — so a colon-separated id would be one dependency
 * upgrade (or one report setting id containing a colon) away from failing
 * every enqueue. The "report-" prefix also keeps the id from ever being
 * all-digits, which BullMQ rejects as well.
 *
 * Uniqueness is unambiguous despite "-" appearing inside a report setting id:
 * the trailing ten characters are always the YYYY-MM-DD report date, so the
 * remainder is exactly the report setting id.
 */
export const buildReportJobId = (payload: ReportJobPayload): string =>
  `report-${payload.reportSettingId}-${payload.reportDate}`;

const isNonEmptyString = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0;

/**
 * Pure parse of an untrusted queue payload, mirroring how the internal report
 * date is validated by a domain service rather than Zod: this runs inside a
 * worker, not behind the HTTP validation middleware.
 *
 * Unknown fields are rejected rather than ignored, matching the project's
 * global strict-input stance. Here it also enforces the payload contract from
 * the other side: a job carrying anything beyond these four identifiers was not
 * written by this scheduler and is never processed.
 */
export const parseReportJobPayload = (value: unknown): ReportJobPayload | null => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }

  const candidate = value as Record<string, unknown>;
  const keys = Object.keys(candidate);

  if (keys.length !== REPORT_JOB_PAYLOAD_FIELDS.length) {
    return null;
  }

  if (!REPORT_JOB_PAYLOAD_FIELDS.every((field) => isNonEmptyString(candidate[field]))) {
    return null;
  }

  return {
    reportSettingId: candidate.reportSettingId as string,
    companyId: candidate.companyId as string,
    applicationId: candidate.applicationId as string,
    reportDate: candidate.reportDate as string
  };
};

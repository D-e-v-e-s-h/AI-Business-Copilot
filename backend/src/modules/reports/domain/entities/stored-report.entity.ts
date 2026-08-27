/**
 * Architecture_Design.excalidraw "📘 Collection 10: reports" — the metadata of
 * one generated PDF report. The PDF bytes themselves live in Firebase Cloud
 * Storage ("PDF bytes are never stored in Firestore"); this document only
 * records where they are and how to name them.
 *
 * Named `StoredReport` rather than `Report`/`ReportDocument` because
 * `ReportDocument` is already the Milestone 15 *input* to the PDF renderer —
 * two different things that would otherwise share a name in the same module.
 */
export type StoredReport = {
  /** `report:<reportSettingId>:<reportDate>` — deterministic, see `buildReportId`. */
  reportId: string;
  companyId: string;
  applicationId: string;
  reportSettingId: string;
  /** The report's calendar date, `YYYY-MM-DD`. */
  reportDate: string;
  /** `reports/<companyId>/<reportSettingId>/<reportDate>.pdf`. */
  storagePath: string;
  /** `business-report-<reportDate>.pdf`. */
  fileName: string;
  contentType: string;
  fileSize: number;
  /** ISO-8601 string, matching every other collection in this codebase. */
  createdAt: string;
  /**
   * A `Date` rather than an ISO string — deliberately the one exception.
   *
   * The Excalidraw states "expiresAt uses a Firestore Timestamp because it is
   * the Firestore TTL field", and a Firestore TTL policy only deletes documents
   * whose TTL field is a *Timestamp*; a string is silently ignored by the
   * policy. `Date` is the framework-free way to say that from the domain: the
   * Firestore SDK serializes a `Date` to a Timestamp on write and hands one back
   * on read, so the domain never imports firebase-admin to express the type.
   */
  expiresAt: Date;
};

/** Every stored report is a PDF; the field exists so a reader need not assume it. */
export const REPORT_CONTENT_TYPE = "application/pdf";

/** "Reports are retained for 90 days." */
export const REPORT_RETENTION_DAYS = 90;

const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1000;

/**
 * The frozen report id rule, `report:<reportSettingId>:<reportDate>`.
 *
 * Deterministic on purpose: `Store Report` runs inside a BullMQ job with
 * `attempts: 3`, so a retry must converge on the same Firestore document rather
 * than adding one per attempt.
 *
 * **This is not the BullMQ job id**, which the Excalidraw calls out explicitly
 * ("reportId is intentionally different from the BullMQ report jobId"). The job
 * id is `report-<reportSettingId>-<reportDate>` and is colon-free because
 * BullMQ rejects colon-bearing custom ids outside a legacy compatibility branch
 * (see `report-job.entity.ts`). Firestore document ids have no such
 * restriction, so the architecture's colon form is used here verbatim. The two
 * strings look alike and are never interchangeable.
 */
export const buildReportId = (reportSettingId: string, reportDate: string): string =>
  `report:${reportSettingId}:${reportDate}`;

/**
 * The frozen storage path, `reports/<companyId>/<reportSettingId>/<reportDate>.pdf`.
 *
 * Company-scoped in its first segment so one tenant's objects can never be
 * reached by guessing another tenant's path, and deterministic so a retry
 * overwrites the same object instead of accumulating one per attempt.
 */
export const buildReportStoragePath = (companyId: string, reportSettingId: string, reportDate: string): string =>
  `reports/${companyId}/${reportSettingId}/${reportDate}.pdf`;

/**
 * The frozen download file name, `business-report-<reportDate>.pdf`.
 *
 * Deliberately *not* `buildReportDocumentFileName` from
 * `report-delivery-policy.service.ts`: that one names the WhatsApp attachment
 * after the customer's application and is Milestone 26 behaviour this milestone
 * must not change. This one is the frozen Milestone 27 rule for the stored
 * object and the `Content-Disposition` of the download.
 */
export const buildReportFileName = (reportDate: string): string => `business-report-${reportDate}.pdf`;

/**
 * Retention measured from when the report was first produced, so an idempotent
 * retry that preserves `createdAt` preserves the expiry with it — the report is
 * one report, and re-storing its bytes does not restart its 90 days.
 */
export const computeReportExpiry = (createdAt: string): Date =>
  new Date(new Date(createdAt).getTime() + REPORT_RETENTION_DAYS * MILLISECONDS_PER_DAY);

/**
 * "Report APIs exclude reports whose expiresAt has passed."
 *
 * Applied in the read path as well as by the TTL policy, because a TTL deletion
 * is asynchronous and may lag by up to ~24 hours: without this check an expired
 * report would still be listable and downloadable during that window.
 */
export const isStoredReportExpired = (report: Pick<StoredReport, "expiresAt">, now: Date): boolean => {
  const expiresAt = report.expiresAt.getTime();

  // An unreadable expiry counts as expired. `NaN <= now` is false, so the
  // naive comparison would make a malformed document visible forever *and*
  // invisible to the TTL policy, which also ignores a non-Timestamp field —
  // the one combination with no way back. Hiding it is the safe direction.
  return Number.isNaN(expiresAt) || expiresAt <= now.getTime();
};

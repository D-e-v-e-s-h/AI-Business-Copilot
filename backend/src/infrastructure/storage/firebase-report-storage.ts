import type { ReportStorageObject, ReportStoragePort } from "../../modules/reports/domain/ports/report-storage.js";

/**
 * The narrow structural slice of the Cloud Storage SDK this adapter uses,
 * declared locally rather than imported from `@google-cloud/storage` — the same
 * pattern every Firestore repository follows, so a test can drive this class
 * without the SDK and without `config/env.ts`.
 */
export interface ReportStorageFile {
  save(body: Buffer, options: { contentType: string; metadata?: Record<string, unknown>; resumable?: boolean }): Promise<unknown>;
  download(): Promise<[Buffer]>;
  exists(): Promise<[boolean]>;
}

export interface ReportStorageBucket {
  file(path: string): ReportStorageFile;
}

/** Errors the SDK raises for "the object is not there", by HTTP status. */
const NOT_FOUND_STATUS_CODES = new Set([404, 416]);

const isNotFound = (error: unknown): boolean =>
  typeof error === "object" &&
  error !== null &&
  "code" in error &&
  NOT_FOUND_STATUS_CODES.has(Number((error as { code: unknown }).code));

/**
 * Architecture_Design.excalidraw's `Store Report` node over Firebase Cloud
 * Storage: "PDF files are stored in Firebase Cloud Storage. Firestore stores
 * report metadata only."
 *
 * Firebase Admin is already a dependency and is already initialized for
 * Firestore, so this adds no new provider, package or credential — only a
 * bucket name.
 *
 * **`upload` deliberately does not catch.** Storage is a required step, so a
 * failure has to reach the worker and let the existing BullMQ retry run. This
 * is the opposite of `WhatsAppCloudReportSender`, which never throws, and the
 * difference is the point: a report that cannot be stored is not a report.
 *
 * `resumable: false` because a report is a single small PDF written in one
 * call; a resumable session would add a round trip and leave abandoned sessions
 * behind on a failure that BullMQ is about to retry anyway.
 *
 * Retention is **not** implemented here. "Cloud Storage lifecycle rules remove
 * expired PDF files" and "are configured at the bucket level" — so deletion is
 * bucket configuration applied out of band, exactly like Milestone 26's Meta
 * template. Nothing in this codebase deletes a report object, by design.
 */
export class FirebaseReportStorage implements ReportStoragePort {
  public constructor(private readonly bucket: ReportStorageBucket) {}

  public async upload(object: ReportStorageObject): Promise<void> {
    await this.bucket.file(object.storagePath).save(object.body, {
      contentType: object.contentType,
      resumable: false,
      // `contentDisposition` travels with the object so a download initiated
      // anywhere carries the frozen file name. The API route sets its own
      // header too, because the object metadata is not what an HTTP client
      // fetching from this backend ever sees.
      metadata: { contentDisposition: `attachment; filename="${object.fileName}"` }
    });
  }

  public async download(storagePath: string): Promise<Buffer | null> {
    try {
      const [contents] = await this.bucket.file(storagePath).download();

      return contents;
    } catch (error) {
      // A 90-day lifecycle rule deletes the object independently of the
      // Firestore TTL policy, so "metadata still there, bytes gone" is an
      // expected state and answers 404 rather than 500. Anything else — a
      // permission or transport failure — is a real fault and is rethrown.
      if (isNotFound(error)) {
        return null;
      }

      throw error;
    }
  }
}

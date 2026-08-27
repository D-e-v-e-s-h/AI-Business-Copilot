/** What the storage adapter needs in order to persist one report's bytes. */
export type ReportStorageObject = {
  /** `reports/<companyId>/<reportSettingId>/<reportDate>.pdf`. */
  storagePath: string;
  contentType: string;
  /** Suggested download name, stored as object metadata. */
  fileName: string;
  body: Buffer;
};

/**
 * The Excalidraw Report Generation Flow's `Store Report` node, behind a port so
 * the bucket and the Cloud Storage SDK stay in `infrastructure/` and the report
 * use case never learns which provider holds the bytes.
 *
 * **`upload` throws on failure — deliberately unlike `ReportDeliveryPort`.**
 * Delivery never rejects because a report that already exists must not be lost
 * for want of a message. Storage is the opposite case: the Excalidraw states
 * "Store Report is a required step" and "If report storage fails, the
 * report-generation job fails and BullMQ retries the job", so a failure here has
 * to propagate out of report generation and reach the worker.
 *
 * `download` returns `null` for an object that is not there, rather than
 * throwing: a lifecycle rule deletes PDFs at 90 days and a Firestore TTL
 * deletion can lag behind it, so "metadata exists, bytes do not" is a reachable
 * state that must answer 404 rather than 500. A transport or permission failure
 * still throws, because that is not the same fact.
 */
export interface ReportStoragePort {
  upload(object: ReportStorageObject): Promise<void>;
  download(storagePath: string): Promise<Buffer | null>;
}

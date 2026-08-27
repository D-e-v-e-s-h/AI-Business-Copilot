import { FirestoreReportRepository } from "../../src/infrastructure/firestore/repository/report.repository.js";
import type {
  ReportStorageObject,
  ReportStoragePort
} from "../../src/modules/reports/domain/ports/report-storage.js";
import { StoreReportUseCase } from "../../src/modules/reports/usecase/store-report.usecase.js";
import { FakeFirestore } from "./firestore.js";

/**
 * An in-memory stand-in for Firebase Cloud Storage, shared by the Milestone 27
 * unit and integration tests.
 *
 * It records every call rather than only the final state, because most of what
 * M27 has to prove is about call *sequences*: that an object is written before
 * its metadata, that a retry re-writes the same path instead of a second one,
 * and that a failed upload stops the pipeline before WhatsApp is reached.
 */
export class InMemoryReportStorage implements ReportStoragePort {
  /** Final contents, by storage path. */
  public readonly objects = new Map<string, ReportStorageObject>();

  /** Every upload path, in call order — so a retry is visibly a second write. */
  public readonly uploads: string[] = [];

  public readonly downloads: string[] = [];

  /** When set, the next `upload` rejects with it and then it is cleared. */
  public failNextUpload?: Error;

  /** When set, every `upload` rejects with it. */
  public failUpload?: Error;

  /** Paths whose bytes have been removed, standing in for a lifecycle deletion. */
  private readonly deleted = new Set<string>();

  public async upload(object: ReportStorageObject): Promise<void> {
    this.uploads.push(object.storagePath);

    const oneOff = this.failNextUpload;

    if (oneOff) {
      this.failNextUpload = undefined;
      throw oneOff;
    }

    if (this.failUpload) {
      throw this.failUpload;
    }

    this.deleted.delete(object.storagePath);
    this.objects.set(object.storagePath, { ...object, body: Buffer.from(object.body) });
  }

  public async download(storagePath: string): Promise<Buffer | null> {
    this.downloads.push(storagePath);

    if (this.deleted.has(storagePath)) {
      return null;
    }

    const object = this.objects.get(storagePath);

    return object ? Buffer.from(object.body) : null;
  }

  /** Simulates the 90-day bucket lifecycle rule removing the PDF. */
  public expireObject(storagePath: string): void {
    this.objects.delete(storagePath);
    this.deleted.add(storagePath);
  }
}

/**
 * The real `StoreReportUseCase` over the real `FirestoreReportRepository`,
 * backed by the in-memory Firestore fake and the storage stand-in above — so a
 * test exercises the actual repository and entity rules, not a re-implementation
 * of them.
 */
export const createReportStore = (
  options: { firestore?: FakeFirestore; now?: () => Date } = {}
) => {
  const firestore = options.firestore ?? new FakeFirestore();
  const storage = new InMemoryReportStorage();
  const repository = new FirestoreReportRepository(firestore);
  const storeReport = new StoreReportUseCase(repository, storage, options.now);

  return { firestore, storage, repository, storeReport };
};

import assert from "node:assert/strict";
import test from "node:test";

import {
  FirebaseReportStorage,
  type ReportStorageBucket,
  type ReportStorageFile
} from "../src/infrastructure/storage/firebase-report-storage.js";

type SaveCall = { path: string; body: Buffer; options: Record<string, unknown> };

const bucketWith = (files: Record<string, Partial<ReportStorageFile>>, calls: SaveCall[] = []) => {
  const bucket: ReportStorageBucket = {
    file: (path: string) => ({
      save: async (body, options) => {
        calls.push({ path, body, options: options as unknown as Record<string, unknown> });
      },
      download: async (): Promise<[Buffer]> => {
        const stub = files[path];

        if (!stub?.download) {
          const error = Object.assign(new Error("No such object"), { code: 404 });
          throw error;
        }

        return stub.download();
      },
      exists: async (): Promise<[boolean]> => [Boolean(files[path])],
      ...files[path]
    })
  };

  return { bucket, calls };
};

const object = {
  storagePath: "reports/company-1/rs-1/2026-08-27.pdf",
  contentType: "application/pdf",
  fileName: "business-report-2026-08-27.pdf",
  body: Buffer.from("%PDF-1.7")
};

test("uploads to the exact storage path, as a PDF, in a single non-resumable write", async () => {
  const { bucket, calls } = bucketWith({});

  await new FirebaseReportStorage(bucket).upload(object);

  assert.equal(calls.length, 1);
  assert.equal(calls[0]?.path, "reports/company-1/rs-1/2026-08-27.pdf");
  assert.deepEqual(calls[0]?.body, object.body);
  assert.equal(calls[0]?.options.contentType, "application/pdf");
  assert.equal(calls[0]?.options.resumable, false);
});

test("the frozen file name travels with the object", async () => {
  const { bucket, calls } = bucketWith({});

  await new FirebaseReportStorage(bucket).upload(object);

  assert.deepEqual(calls[0]?.options.metadata, {
    contentDisposition: 'attachment; filename="business-report-2026-08-27.pdf"'
  });
});

test("an upload failure propagates, so the report-generation job fails and BullMQ retries", async () => {
  // Deliberately unlike WhatsAppCloudReportSender, which never throws: "Store
  // Report is a required step", so this failure has to reach the worker.
  const bucket: ReportStorageBucket = {
    file: () => ({
      save: async () => {
        throw new Error("bucket unavailable");
      },
      download: async (): Promise<[Buffer]> => assert.fail("not reached"),
      exists: async (): Promise<[boolean]> => [false]
    })
  };

  await assert.rejects(() => new FirebaseReportStorage(bucket).upload(object), /bucket unavailable/);
});

test("downloads the stored bytes", async () => {
  const { bucket } = bucketWith({
    [object.storagePath]: { download: async (): Promise<[Buffer]> => [Buffer.from("%PDF-1.7 stored")] }
  });

  const contents = await new FirebaseReportStorage(bucket).download(object.storagePath);

  assert.deepEqual(contents, Buffer.from("%PDF-1.7 stored"));
});

test("a missing object is null, not an exception", async () => {
  // The 90-day lifecycle rule deletes PDFs independently of the Firestore TTL
  // policy, so "metadata present, bytes gone" answers 404 rather than 500.
  const { bucket } = bucketWith({});

  assert.equal(await new FirebaseReportStorage(bucket).download(object.storagePath), null);
});

test("a permission or transport fault is rethrown rather than read as absence", async () => {
  const bucket: ReportStorageBucket = {
    file: () => ({
      save: async () => undefined,
      download: async (): Promise<[Buffer]> => {
        throw Object.assign(new Error("Forbidden"), { code: 403 });
      },
      exists: async (): Promise<[boolean]> => [true]
    })
  };

  await assert.rejects(() => new FirebaseReportStorage(bucket).download(object.storagePath), /Forbidden/);
});

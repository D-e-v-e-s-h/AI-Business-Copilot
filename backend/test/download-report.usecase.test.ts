import assert from "node:assert/strict";
import test from "node:test";

import { DownloadReportUseCase } from "../src/modules/reports/usecase/download-report.usecase.js";
import { AppError } from "../src/shared/errors/app-error.js";
import { createReportStore } from "./helpers/report-storage.js";

const pdf = Buffer.from("%PDF-1.7 report bytes");

const seed = async (options: { now?: () => Date } = {}) => {
  const store = createReportStore({ now: options.now ?? (() => new Date("2026-08-27T05:00:00.000Z")) });

  const report = await store.storeReport.execute({
    companyId: "company-1",
    applicationId: "app-1",
    reportSettingId: "rs-1",
    reportDate: "2026-08-27",
    pdf
  });

  return { ...store, report };
};

const rejectsNotFound = async (promise: Promise<unknown>): Promise<AppError> => {
  const error = await promise.then(
    () => undefined,
    (caught: unknown) => caught
  );

  assert.ok(error instanceof AppError, "expected an AppError");
  assert.equal(error.statusCode, 404);
  assert.equal(error.code, "NOT_FOUND");

  return error;
};

test("returns the stored PDF and its metadata", async () => {
  const { repository, storage, report } = await seed();
  const useCase = new DownloadReportUseCase(repository, storage, () => new Date("2026-08-27T06:00:00.000Z"));

  const result = await useCase.execute("company-1", report.reportId);

  assert.deepEqual(result.pdf, pdf);
  assert.equal(result.report.fileName, "business-report-2026-08-27.pdf");
  assert.equal(result.report.contentType, "application/pdf");
  assert.deepEqual(storage.downloads, [report.storagePath]);
});

test("another company's report is a 404, never a 403", async () => {
  // A 403 would confirm that the id exists, which is itself a cross-tenant
  // disclosure. The repository is company-scoped, so it simply reads as absent.
  const { repository, storage, report } = await seed();
  const useCase = new DownloadReportUseCase(repository, storage, () => new Date("2026-08-27T06:00:00.000Z"));

  await rejectsNotFound(useCase.execute("company-2", report.reportId));
  assert.deepEqual(storage.downloads, [], "a foreign report never reaches storage at all");
});

test("an unknown reportId is a 404", async () => {
  const { repository, storage } = await seed();
  const useCase = new DownloadReportUseCase(repository, storage, () => new Date("2026-08-27T06:00:00.000Z"));

  await rejectsNotFound(useCase.execute("company-1", "report:rs-9:2026-08-27"));
});

test("an expired report is a 404 even while its document still exists", async () => {
  // A Firestore TTL deletion is asynchronous and can lag the expiry by up to a
  // day, so the read path enforces the exclusion too.
  const { repository, storage, report, firestore } = await seed();
  const useCase = new DownloadReportUseCase(repository, storage, () => new Date("2026-11-26T00:00:00.000Z"));

  assert.equal(firestore.count("reports"), 1, "the document is still there…");
  await rejectsNotFound(useCase.execute("company-1", report.reportId));
  assert.deepEqual(storage.downloads, [], "…and expiry is decided before storage is touched");
});

test("a report whose object the lifecycle rule already removed is a 404", async () => {
  // The bucket lifecycle rule and the Firestore TTL policy run independently,
  // so "metadata present, bytes gone" is a reachable state — and it is a 404,
  // not a 500.
  const { repository, storage, report } = await seed();
  storage.expireObject(report.storagePath);

  const useCase = new DownloadReportUseCase(repository, storage, () => new Date("2026-08-27T06:00:00.000Z"));

  const error = await rejectsNotFound(useCase.execute("company-1", report.reportId));
  assert.match(error.message, /no longer available/);
});

test("a genuine storage fault is not disguised as a 404", async () => {
  const { repository, report } = await seed();
  const useCase = new DownloadReportUseCase(
    repository,
    {
      upload: async () => undefined,
      download: async () => {
        throw new Error("storage permission denied");
      }
    },
    () => new Date("2026-08-27T06:00:00.000Z")
  );

  await assert.rejects(() => useCase.execute("company-1", report.reportId), /storage permission denied/);
});

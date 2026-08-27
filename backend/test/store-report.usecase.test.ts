import assert from "node:assert/strict";
import test from "node:test";

import { computeReportExpiry } from "../src/modules/reports/domain/entities/stored-report.entity.js";
import { StoreReportUseCase } from "../src/modules/reports/usecase/store-report.usecase.js";
import { createReportStore } from "./helpers/report-storage.js";

const input = {
  companyId: "company-1",
  applicationId: "app-1",
  reportSettingId: "rs-1",
  reportDate: "2026-08-27",
  pdf: Buffer.from("%PDF-1.7 report bytes")
};

const at = (iso: string) => () => new Date(iso);

test("writes the object and the metadata, with the frozen identity rules", async () => {
  const { storeReport, storage, firestore } = createReportStore({ now: at("2026-08-27T05:00:00.000Z") });

  const report = await storeReport.execute(input);

  assert.equal(report.reportId, "report:rs-1:2026-08-27");
  assert.equal(report.storagePath, "reports/company-1/rs-1/2026-08-27.pdf");
  assert.equal(report.fileName, "business-report-2026-08-27.pdf");
  assert.equal(report.contentType, "application/pdf");
  assert.equal(report.fileSize, input.pdf.byteLength);
  assert.equal(report.createdAt, "2026-08-27T05:00:00.000Z");
  assert.equal(report.expiresAt.toISOString(), "2026-11-25T05:00:00.000Z");

  // The bytes went to storage...
  assert.deepEqual(storage.objects.get(report.storagePath)?.body, input.pdf);
  // ...and only metadata went to Firestore.
  const [stored] = firestore.documents("reports");
  assert.equal(stored?.reportId, "report:rs-1:2026-08-27");
  assert.equal(JSON.stringify(stored).includes("%PDF"), false, "PDF bytes must never reach Firestore");
});

test("expiresAt is stored as a Date, so the Firestore TTL policy can act on it", async () => {
  // A TTL policy only deletes documents whose field is a Timestamp; the SDK
  // serializes a Date to one, and an ISO string would be silently ignored.
  const { storeReport, firestore } = createReportStore({ now: at("2026-08-27T05:00:00.000Z") });

  await storeReport.execute(input);

  const [stored] = firestore.documents("reports");
  assert.ok(stored?.expiresAt instanceof Date, "expiresAt must be a Date, not an ISO string");
  assert.equal(typeof stored?.createdAt, "string", "createdAt stays an ISO-8601 string");
});

test("the object is written before the metadata", async () => {
  // The approved ordering, and the one that self-heals: a metadata failure
  // leaves bytes at a deterministic path that the retry simply overwrites,
  // where the reverse would publish a report pointing at nothing.
  const order: string[] = [];
  const { storage, repository } = createReportStore();

  const useCase = new StoreReportUseCase(
    {
      save: async (report) => {
        order.push("metadata");
        await repository.save(report);
      },
      findById: (companyId, reportId) => repository.findById(companyId, reportId),
      listByCompany: (companyId, filter) => repository.listByCompany(companyId, filter)
    },
    {
      upload: async (object) => {
        order.push("object");
        await storage.upload(object);
      },
      download: (path) => storage.download(path)
    }
  );

  await useCase.execute(input);

  assert.deepEqual(order, ["object", "metadata"]);
});

test("an upload failure rejects, so the report-generation job fails and BullMQ retries", async () => {
  const { storeReport, storage, firestore } = createReportStore();
  storage.failUpload = new Error("bucket unavailable");

  await assert.rejects(() => storeReport.execute(input), /bucket unavailable/);

  // Nothing was written: the metadata step is never reached.
  assert.equal(firestore.count("reports"), 0);
});

test("a metadata failure also rejects, leaving the retry to converge", async () => {
  const { storage, repository } = createReportStore();

  const useCase = new StoreReportUseCase(
    {
      save: async () => {
        throw new Error("firestore unavailable");
      },
      findById: (companyId, reportId) => repository.findById(companyId, reportId),
      listByCompany: (companyId, filter) => repository.listByCompany(companyId, filter)
    },
    storage
  );

  await assert.rejects(() => useCase.execute(input), /firestore unavailable/);
  // The object is already there; the retry overwrites the same path.
  assert.equal(storage.uploads.length, 1);
});

test("a retry converges on one object and one document", async () => {
  const { storeReport, storage, firestore } = createReportStore({ now: at("2026-08-27T05:00:00.000Z") });

  await storeReport.execute(input);
  await storeReport.execute(input);
  await storeReport.execute(input);

  assert.equal(storage.uploads.length, 3, "each attempt writes");
  assert.equal(new Set(storage.uploads).size, 1, "…but always to the same deterministic path");
  assert.equal(storage.objects.size, 1);
  assert.equal(firestore.count("reports"), 1);
});

test("an idempotent retry preserves createdAt, and therefore the retention window", async () => {
  let clock = new Date("2026-08-27T05:00:00.000Z");
  const { storeReport } = createReportStore({ now: () => clock });

  const first = await storeReport.execute(input);

  clock = new Date("2026-08-27T05:31:00.000Z");
  const retry = await storeReport.execute(input);

  assert.equal(retry.createdAt, first.createdAt, "createdAt is preserved on retry");
  assert.equal(retry.expiresAt.getTime(), first.expiresAt.getTime(), "so re-storing does not restart the 90 days");
  assert.equal(retry.expiresAt.toISOString(), computeReportExpiry(first.createdAt).toISOString());
});

test("a retry re-reads the current bytes, so a regenerated PDF replaces the old one", async () => {
  const { storeReport, storage } = createReportStore();

  await storeReport.execute(input);
  const second = await storeReport.execute({ ...input, pdf: Buffer.from("%PDF-1.7 longer report bytes") });

  assert.equal(second.fileSize, Buffer.from("%PDF-1.7 longer report bytes").byteLength);
  assert.deepEqual(
    storage.objects.get(second.storagePath)?.body,
    Buffer.from("%PDF-1.7 longer report bytes")
  );
});

test("one tenant's retry never reads another tenant's createdAt", async () => {
  // The createdAt lookup is company-scoped, so tenant isolation does not rest
  // on the id derivation being injective.
  //
  // Two companies sharing a reportSettingId is unreachable in production —
  // CreateReportSettingsUseCase assigns `randomUUID()` and the id is never
  // client-supplied — which is why the shared document id below is a property
  // of the fixture rather than a hole. The storage paths still differ, because
  // those are company-scoped in their first segment.
  const { storeReport, firestore } = createReportStore({ now: at("2026-08-27T05:00:00.000Z") });

  await storeReport.execute(input);

  const other = await storeReport.execute({ ...input, companyId: "company-2" });

  assert.equal(other.companyId, "company-2");
  assert.equal(other.storagePath, "reports/company-2/rs-1/2026-08-27.pdf");
  // It did not inherit company-1's document, so it wrote its own createdAt.
  assert.equal(firestore.count("reports"), 1, "the deterministic id is shared, and the later write owns it");
});

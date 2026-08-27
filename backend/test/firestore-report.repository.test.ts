import assert from "node:assert/strict";
import test from "node:test";

import { FirestoreReportRepository } from "../src/infrastructure/firestore/repository/report.repository.js";
import {
  computeReportExpiry,
  type StoredReport
} from "../src/modules/reports/domain/entities/stored-report.entity.js";
import { FakeFirestore } from "./helpers/firestore.js";

const now = new Date("2026-08-27T06:00:00.000Z");
const page = { page: 1, limit: 20, now };

const aReport = (overrides: Partial<StoredReport> = {}): StoredReport => {
  const reportDate = overrides.reportDate ?? "2026-08-27";
  const reportSettingId = overrides.reportSettingId ?? "rs-1";
  const companyId = overrides.companyId ?? "company-1";
  const createdAt = overrides.createdAt ?? `${reportDate}T05:00:00.000Z`;

  return {
    reportId: `report:${reportSettingId}:${reportDate}`,
    companyId,
    applicationId: "app-1",
    reportSettingId,
    reportDate,
    storagePath: `reports/${companyId}/${reportSettingId}/${reportDate}.pdf`,
    fileName: `business-report-${reportDate}.pdf`,
    contentType: "application/pdf",
    fileSize: 2048,
    createdAt,
    expiresAt: computeReportExpiry(createdAt),
    ...overrides
  };
};

test("save upserts by the deterministic reportId rather than adding a document", async () => {
  const firestore = new FakeFirestore();
  const repository = new FirestoreReportRepository(firestore);

  await repository.save(aReport());
  await repository.save(aReport({ fileSize: 4096 }));

  assert.equal(firestore.count("reports"), 1);
  assert.equal(firestore.documents("reports")[0]?.fileSize, 4096);
});

test("save writes to the reports collection", async () => {
  const firestore = new FakeFirestore();

  await new FirestoreReportRepository(firestore).save(aReport());

  assert.ok(firestore.accessed.includes("reports"));
});

test("findById is company-scoped: another tenant's report reads as absent", async () => {
  const firestore = new FakeFirestore();
  const repository = new FirestoreReportRepository(firestore);
  const report = aReport();

  await repository.save(report);

  assert.equal((await repository.findById("company-1", report.reportId))?.reportId, report.reportId);
  assert.equal(await repository.findById("company-2", report.reportId), null);
});

test("findById returns null for an unknown id", async () => {
  const repository = new FirestoreReportRepository(new FakeFirestore());

  assert.equal(await repository.findById("company-1", "report:rs-9:2026-08-27"), null);
});

/**
 * A client that answers with one document exactly as given — unlike
 * `FakeFirestore`, which `structuredClone`s and so cannot carry a Timestamp's
 * `toDate` method.
 */
const clientReturning = (data: Record<string, unknown>) => ({
  collection: () => ({
    where() {
      return this;
    },
    get: async () => ({ docs: [{ exists: true, data: () => data }] }),
    doc: () => ({
      set: async () => undefined,
      get: async () => ({ exists: true, data: () => data })
    })
  })
});

test("a Firestore Timestamp round-trips back into a Date", async () => {
  // Real Firestore hands `expiresAt` back as a Timestamp, not a Date. The
  // repository normalizes it so the domain only ever sees a Date — which is
  // what lets `isStoredReportExpired` compare it at all.
  const report = aReport();
  const expiresAt = report.expiresAt;
  const client = clientReturning({ ...report, expiresAt: { toDate: () => expiresAt } });

  const loaded = await new FirestoreReportRepository(client).findById("company-1", report.reportId);

  assert.ok(loaded?.expiresAt instanceof Date);
  assert.equal(loaded?.expiresAt.getTime(), expiresAt.getTime());
});

test("an ISO string expiry is still readable, rather than failing the whole page", async () => {
  const report = aReport();
  const client = clientReturning({ ...report, expiresAt: report.expiresAt.toISOString() });

  const loaded = await new FirestoreReportRepository(client).findById("company-1", report.reportId);

  assert.equal(loaded?.expiresAt.getTime(), report.expiresAt.getTime());
});

test("listByCompany filters, orders, excludes expired and paginates", async () => {
  const firestore = new FakeFirestore();
  const repository = new FirestoreReportRepository(firestore);

  for (const reportDate of ["2026-08-25", "2026-08-26", "2026-08-27"]) {
    await repository.save(aReport({ reportDate }));
  }

  await repository.save(aReport({ reportSettingId: "rs-2", reportDate: "2026-08-27", applicationId: "app-2" }));
  await repository.save(aReport({ companyId: "company-2", reportSettingId: "rs-9" }));
  await repository.save(aReport({ reportDate: "2026-01-01", reportSettingId: "rs-old" }));

  const all = await repository.listByCompany("company-1", page);

  assert.equal(all.total, 4, "another tenant's report and an expired one are both excluded");
  assert.deepEqual(all.items.map((report) => report.reportDate), [
    "2026-08-27",
    "2026-08-27",
    "2026-08-26",
    "2026-08-25"
  ]);

  const filtered = await repository.listByCompany("company-1", { ...page, applicationId: "app-2" });
  assert.equal(filtered.total, 1);

  const ranged = await repository.listByCompany("company-1", { ...page, from: "2026-08-26", to: "2026-08-26" });
  assert.equal(ranged.total, 1);
  assert.equal(ranged.items[0]?.reportDate, "2026-08-26");

  const paged = await repository.listByCompany("company-1", { ...page, limit: 2, page: 2 });
  assert.equal(paged.total, 4);
  assert.deepEqual(paged.items.map((report) => report.reportDate), ["2026-08-26", "2026-08-25"]);
});

test("listByCompany asks Firestore for equality filters only", async () => {
  // The structural client this repository declares accepts `"=="` and nothing
  // else, so this is a type-level guarantee as well as a runtime one. It is
  // what keeps the reports collection out of the composite-index requirement.
  const issued: Array<{ field: string; op: string }> = [];

  const recording = {
    collection: () => {
      const query = {
        where(field: string, op: "==", _value: unknown) {
          issued.push({ field, op });

          return query;
        },
        get: async () => ({ docs: [] }),
        doc: () => ({
          set: async () => undefined,
          get: async () => ({ exists: false, data: () => undefined })
        })
      };

      return query;
    }
  };

  await new FirestoreReportRepository(recording).listByCompany("company-1", { ...page, applicationId: "app-2" });

  assert.deepEqual(issued, [
    { field: "companyId", op: "==" },
    { field: "applicationId", op: "==" }
  ]);
});

test("the date range and expiry never reach Firestore", async () => {
  const issued: Array<{ field: string; op: string }> = [];

  const recording = {
    collection: () => {
      const query = {
        where(field: string, op: "==", _value: unknown) {
          issued.push({ field, op });

          return query;
        },
        get: async () => ({ docs: [] }),
        doc: () => ({
          set: async () => undefined,
          get: async () => ({ exists: false, data: () => undefined })
        })
      };

      return query;
    }
  };

  await new FirestoreReportRepository(recording).listByCompany("company-1", {
    ...page,
    from: "2026-08-01",
    to: "2026-08-27"
  });

  assert.deepEqual(issued, [{ field: "companyId", op: "==" }]);
});

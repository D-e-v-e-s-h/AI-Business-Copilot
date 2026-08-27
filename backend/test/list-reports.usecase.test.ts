import assert from "node:assert/strict";
import test from "node:test";

import { ListReportsUseCase } from "../src/modules/reports/usecase/list-reports.usecase.js";
import { createReportStore } from "./helpers/report-storage.js";

const pdf = Buffer.from("%PDF-1.7");

const seed = async () => {
  const store = createReportStore({ now: () => new Date("2026-08-27T05:00:00.000Z") });

  for (const [reportSettingId, applicationId, reportDate] of [
    ["rs-1", "app-1", "2026-08-25"],
    ["rs-1", "app-1", "2026-08-26"],
    ["rs-1", "app-1", "2026-08-27"],
    ["rs-2", "app-2", "2026-08-27"]
  ] as const) {
    await store.storeReport.execute({ companyId: "company-1", applicationId, reportSettingId, reportDate, pdf });
  }

  // Another tenant's report, which must never appear below.
  await store.storeReport.execute({
    companyId: "company-2",
    applicationId: "app-9",
    reportSettingId: "rs-9",
    reportDate: "2026-08-27",
    pdf
  });

  return store;
};

const listing = (store: Awaited<ReturnType<typeof seed>>, now = "2026-08-27T06:00:00.000Z") =>
  new ListReportsUseCase(store.repository, () => new Date(now));

test("returns the company's reports, newest first, with the frozen pagination envelope", async () => {
  const store = await seed();

  const result = await listing(store).execute({ companyId: "company-1", page: 1, limit: 20 });

  assert.equal(result.total, 4);
  assert.equal(result.page, 1);
  assert.equal(result.limit, 20);
  assert.equal(result.totalPages, 1);
  assert.deepEqual(result.items.map((report) => report.reportDate), [
    "2026-08-27",
    "2026-08-27",
    "2026-08-26",
    "2026-08-25"
  ]);
});

test("one company never sees another company's reports", async () => {
  const store = await seed();

  const mine = await listing(store).execute({ companyId: "company-1", page: 1, limit: 50 });
  const theirs = await listing(store).execute({ companyId: "company-2", page: 1, limit: 50 });

  assert.equal(mine.total, 4);
  assert.ok(mine.items.every((report) => report.companyId === "company-1"));
  assert.equal(theirs.total, 1);
  assert.equal(theirs.items[0]?.companyId, "company-2");
});

test("filters by applicationId", async () => {
  const store = await seed();

  const result = await listing(store).execute({ companyId: "company-1", applicationId: "app-2", page: 1, limit: 20 });

  assert.equal(result.total, 1);
  assert.equal(result.items[0]?.applicationId, "app-2");
});

test("filters by an inclusive report-date range", async () => {
  const store = await seed();

  const result = await listing(store).execute({
    companyId: "company-1",
    from: "2026-08-26",
    to: "2026-08-26",
    page: 1,
    limit: 20
  });

  assert.equal(result.total, 1);
  assert.equal(result.items[0]?.reportDate, "2026-08-26");
});

test("totalPages follows the filtered total, not the collection size", async () => {
  const store = await seed();

  const result = await listing(store).execute({ companyId: "company-1", page: 1, limit: 3 });

  assert.equal(result.total, 4);
  assert.equal(result.totalPages, 2);
  assert.equal(result.items.length, 3);
});

test("excludes reports whose expiresAt has passed", async () => {
  const store = await seed();

  // 90 days after 2026-08-27T05:00Z is 2026-11-25T05:00Z; look just past it.
  const result = await listing(store, "2026-11-25T06:00:00.000Z").execute({
    companyId: "company-1",
    page: 1,
    limit: 20
  });

  assert.equal(result.total, 0);
  assert.deepEqual(result.items, []);
  assert.equal(store.firestore.count("reports"), 5, "the documents are still there; the API just hides them");
});

test("reads the clock once per call, so expiry cannot shift mid-page", async () => {
  const store = await seed();
  let reads = 0;

  const useCase = new ListReportsUseCase(store.repository, () => {
    reads += 1;

    return new Date("2026-08-27T06:00:00.000Z");
  });

  await useCase.execute({ companyId: "company-1", page: 1, limit: 20 });

  assert.equal(reads, 1);
});

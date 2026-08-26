import assert from "node:assert/strict";
import test from "node:test";

import {
  FirestoreReportSettingsRepository,
  type ReportSettingsFirestoreClient
} from "../src/infrastructure/firestore/repository/report-settings.repository.js";
import type { ReportSettings } from "../src/modules/report-settings/domain/entities/report-settings.entity.js";

const settings = (overrides: Partial<ReportSettings> = {}): ReportSettings => ({
  reportSettingId: "rs-1",
  companyId: "company-1",
  applicationId: "app-1",
  isEnabled: true,
  reportTime: "08:00",
  timezone: "Asia/Kolkata",
  reportFrequency: "DAILY",
  deliveryChannel: "WHATSAPP",
  deliveryDestination: "+919876543210",
  selectedSections: ["salesTrend"],
  sectionToolMapping: { salesTrend: "tool-1" },
  sectionFieldMapping: { salesTrend: { labelField: "month", valueField: "total_sales" } },
  createdAt: "2026-08-01T00:00:00.000Z",
  updatedAt: "2026-08-01T00:00:00.000Z",
  ...overrides
});

const createClient = (seed: ReportSettings[] = []) => {
  const documents = new Map<string, Record<string, unknown>>(
    seed.map((item) => [item.reportSettingId, { ...item } as unknown as Record<string, unknown>])
  );
  const collections: string[] = [];

  const buildQuery = (filters: Array<[string, unknown]>): any => ({
    where: (field: string, _op: "==", value: unknown) => buildQuery([...filters, [field, value]]),
    get: async () => ({
      docs: [...documents.values()]
        .filter((data) => filters.every(([field, value]) => data[field] === value))
        .map((data) => ({ exists: true, data: () => data }))
    })
  });

  const client: ReportSettingsFirestoreClient = {
    collection: (name: string) => {
      collections.push(name);

      return {
        ...buildQuery([]),
        doc: (id: string) => ({
          set: async (data: Record<string, unknown>) => {
            documents.set(id, data);
          },
          get: async () => {
            const data = documents.get(id);

            return { exists: Boolean(data), data: () => data };
          }
        })
      };
    }
  };

  return { client, documents, collections };
};

test("writes to the report_settings collection", async () => {
  const { client, collections, documents } = createClient();
  const repository = new FirestoreReportSettingsRepository(client);

  await repository.create(settings());

  assert.deepEqual([...new Set(collections)], ["report_settings"]);
  assert.equal(documents.size, 1);
});

test("create then findById round-trips every field, including sectionFieldMapping", async () => {
  const { client } = createClient();
  const repository = new FirestoreReportSettingsRepository(client);
  const original = settings({
    selectedSections: ["salesTrend", "lowStockProducts"],
    sectionToolMapping: { salesTrend: "tool-1", lowStockProducts: "tool-4" },
    sectionFieldMapping: {
      salesTrend: { labelField: "data.month", valueField: "data.total_sales" },
      lowStockProducts: { nameField: "sku", stockField: "quantity" }
    }
  });

  await repository.create(original);
  const found = await repository.findById("company-1", "rs-1");

  assert.deepEqual(found, original);
});

test("update overwrites the stored document", async () => {
  const { client } = createClient([settings()]);
  const repository = new FirestoreReportSettingsRepository(client);

  await repository.update(settings({ isEnabled: false, reportTime: "20:00" }));
  const found = await repository.findById("company-1", "rs-1");

  assert.equal(found?.isEnabled, false);
  assert.equal(found?.reportTime, "20:00");
});

test("findById does not return another company's document", async () => {
  const { client } = createClient([settings()]);
  const repository = new FirestoreReportSettingsRepository(client);

  assert.equal(await repository.findById("company-2", "rs-1"), null);
});

test("findById returns null for a missing document", async () => {
  const { client } = createClient();
  const repository = new FirestoreReportSettingsRepository(client);

  assert.equal(await repository.findById("company-1", "missing"), null);
});

test("findByApplication scopes by both company and application", async () => {
  const { client } = createClient([
    settings(),
    settings({ reportSettingId: "rs-2", companyId: "company-2", applicationId: "app-1" }),
    settings({ reportSettingId: "rs-3", companyId: "company-1", applicationId: "app-2" })
  ]);
  const repository = new FirestoreReportSettingsRepository(client);

  assert.equal((await repository.findByApplication("company-1", "app-1"))?.reportSettingId, "rs-1");
  assert.equal((await repository.findByApplication("company-2", "app-1"))?.reportSettingId, "rs-2");
  assert.equal((await repository.findByApplication("company-1", "app-2"))?.reportSettingId, "rs-3");
  assert.equal(await repository.findByApplication("company-3", "app-1"), null);
});

test("listEnabledAcrossCompanies returns enabled settings of every company", async () => {
  const { client } = createClient([
    settings(),
    settings({ reportSettingId: "rs-2", companyId: "company-2", applicationId: "app-9" }),
    settings({ reportSettingId: "rs-3", companyId: "company-3", applicationId: "app-7" })
  ]);
  const repository = new FirestoreReportSettingsRepository(client);

  const active = await repository.listEnabledAcrossCompanies();

  assert.deepEqual(
    active.map((item) => item.companyId).sort(),
    ["company-1", "company-2", "company-3"]
  );
});

test("listEnabledAcrossCompanies excludes disabled settings", async () => {
  const { client } = createClient([
    settings(),
    settings({ reportSettingId: "rs-2", companyId: "company-2", isEnabled: false })
  ]);
  const repository = new FirestoreReportSettingsRepository(client);

  const active = await repository.listEnabledAcrossCompanies();

  assert.deepEqual(
    active.map((item) => item.reportSettingId),
    ["rs-1"]
  );
});

test("listEnabledAcrossCompanies preserves each tenant's identifiers", async () => {
  const { client } = createClient([settings({ reportSettingId: "rs-9", companyId: "company-9", applicationId: "app-9" })]);
  const repository = new FirestoreReportSettingsRepository(client);

  const [active] = await repository.listEnabledAcrossCompanies();

  assert.equal(active?.reportSettingId, "rs-9");
  assert.equal(active?.companyId, "company-9");
  assert.equal(active?.applicationId, "app-9");
});

test("listEnabledAcrossCompanies returns an empty list when nothing is enabled", async () => {
  const { client } = createClient([settings({ isEnabled: false })]);
  const repository = new FirestoreReportSettingsRepository(client);

  assert.deepEqual(await repository.listEnabledAcrossCompanies(), []);
});

// --------------------------------------------------------------------------
// Milestone 26 — deliveryDestination
// --------------------------------------------------------------------------

test("round-trips the delivery destination", async () => {
  const { client, documents } = createClient();
  const repository = new FirestoreReportSettingsRepository(client);

  await repository.create(settings({ deliveryDestination: "+14155550123" }));

  assert.equal(documents.get("rs-1")!.deliveryDestination, "+14155550123");
  assert.equal((await repository.findById("company-1", "rs-1"))!.deliveryDestination, "+14155550123");
});

test("omits the key entirely when there is no destination, because Firestore rejects undefined", async () => {
  const { client, documents } = createClient();
  const repository = new FirestoreReportSettingsRepository(client);

  await repository.create(settings({ deliveryDestination: undefined }));

  const stored = documents.get("rs-1")!;

  // `set({ deliveryDestination: undefined })` throws in the real SDK, so the
  // key has to be absent rather than present-and-undefined.
  assert.equal("deliveryDestination" in stored, false);
  assert.equal(Object.values(stored).includes(undefined), false);
});

test("a document stored before the field existed reads back without one", async () => {
  const { client } = createClient();
  const repository = new FirestoreReportSettingsRepository(client);

  await repository.create(settings({ deliveryDestination: undefined }));

  const loaded = await repository.findById("company-1", "rs-1");

  assert.equal(loaded!.deliveryDestination, undefined);
  // Everything else about a legacy document is still perfectly usable — which
  // is why report generation reports it as an undeliverable setting rather
  // than refusing to load it.
  assert.equal(loaded!.isEnabled, true);
});

test("an update can add a destination to a document that had none", async () => {
  const { client, documents } = createClient();
  const repository = new FirestoreReportSettingsRepository(client);

  await repository.create(settings({ deliveryDestination: undefined }));
  await repository.update(settings({ deliveryDestination: "+919876543210" }));

  assert.equal(documents.get("rs-1")!.deliveryDestination, "+919876543210");
});

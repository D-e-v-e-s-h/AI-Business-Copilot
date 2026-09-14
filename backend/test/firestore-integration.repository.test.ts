import assert from "node:assert/strict";
import test from "node:test";

import type { Integration } from "../src/modules/integrations/domain/entities/integration.entity.js";
import type { CredentialsCipher } from "../src/infrastructure/crypto/credentials-cipher.js";
import {
  FirestoreIntegrationRepository,
  type IntegrationFirestoreClient
} from "../src/infrastructure/firestore/repository/integration.repository.js";
import { FakeFirestore } from "./helpers/firestore.js";

const passthroughCipher: CredentialsCipher = {
  encrypt: (payload) => `encrypted(${JSON.stringify(payload)})`,
  decrypt: (payload) => JSON.parse(payload.replace(/^encrypted\(/, "").replace(/\)$/, "")) as Record<string, string>
};

/**
 * Milestone 30. Delegates to the one shared Firestore fake rather than carrying
 * a second hand-rolled model of ordering, pagination and counting — with a thin
 * wrapper that keeps recording writes, which is what several tests below assert
 * on.
 */
class FakeCollection {
  private readonly store = new FakeFirestore();

  public readonly setCalls: Array<{ id: string; data: Record<string, unknown> }> = [];

  public seed(id: string, data: Record<string, unknown>): void {
    this.store.seed("integrations", id, data);
  }

  public client(): IntegrationFirestoreClient {
    const store = this.store;
    const setCalls = this.setCalls;

    return {
      collection: (name: string) => {
        const collection = store.collection(name);

        return {
          doc: (id: string) => {
            const ref = collection.doc(id);

            return {
              get: () => ref.get(),
              set: async (data: Record<string, unknown>) => {
                setCalls.push({ id, data });

                await ref.set(data);
              }
            };
          },
          where: (field: string, op: "==", value: unknown) => collection.where(field, op, value),
          orderBy: (field: string, direction: "asc" | "desc") => collection.orderBy(field, direction),
          offset: (count: number) => collection.offset(count),
          limit: (count: number) => collection.limit(count),
          count: () => collection.count(),
          get: () => collection.get()
        };
      }
    } as unknown as IntegrationFirestoreClient;
  }
}

const fakeClient = (collection: FakeCollection): IntegrationFirestoreClient => collection.client();

const sample: Integration = {
  integrationId: "int-1",
  companyId: "company-1",
  applicationName: "Inventory ERP",
  applicationType: "INVENTORY",
  baseApiUrl: "https://inventory.company.com/api",
  swaggerUrl: "https://inventory.company.com/swagger.json",
  allowedOrigins: ["https://app.company.com"],
  authenticationType: "BEARER",
  credentials: { bearerToken: "secret-token" },
  injectSettings: false,
  settingsPath: null,
  swaggerHash: null,
  status: "PENDING",
  lastSyncedAt: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z"
};

test("create() stores credentials encrypted, never plaintext", async () => {
  const collection = new FakeCollection();
  const repository = new FirestoreIntegrationRepository(fakeClient(collection), passthroughCipher);

  await repository.create(sample);

  const stored = collection.setCalls[0]?.data;
  assert.ok(stored);
  assert.notDeepEqual(stored.credentials, sample.credentials);
  assert.equal(stored.credentials, `encrypted(${JSON.stringify(sample.credentials)})`);
});

test("findById() decrypts credentials back into a plaintext domain object", async () => {
  const collection = new FakeCollection();
  const repository = new FirestoreIntegrationRepository(fakeClient(collection), passthroughCipher);
  await repository.create(sample);

  const found = await repository.findById("company-1", "int-1");

  assert.deepEqual(found, sample);
});

test("findById() returns null when the document belongs to a different company (tenant isolation)", async () => {
  const collection = new FakeCollection();
  const repository = new FirestoreIntegrationRepository(fakeClient(collection), passthroughCipher);
  await repository.create(sample);

  const found = await repository.findById("some-other-company", "int-1");

  assert.equal(found, null);
});

test("findById() returns null when the document does not exist", async () => {
  const collection = new FakeCollection();
  const repository = new FirestoreIntegrationRepository(fakeClient(collection), passthroughCipher);

  const found = await repository.findById("company-1", "missing");

  assert.equal(found, null);
});

test("findByApplicationName() scopes lookups to the given company", async () => {
  const collection = new FakeCollection();
  const repository = new FirestoreIntegrationRepository(fakeClient(collection), passthroughCipher);
  await repository.create(sample);

  const found = await repository.findByApplicationName("company-1", "Inventory ERP");
  const notFound = await repository.findByApplicationName("other-company", "Inventory ERP");

  assert.deepEqual(found, sample);
  assert.equal(notFound, null);
});

test("listByCompany() paginates and sorts results newest-first, scoped by company and status", async () => {
  const collection = new FakeCollection();
  const repository = new FirestoreIntegrationRepository(fakeClient(collection), passthroughCipher);

  const older: Integration = { ...sample, integrationId: "int-1", createdAt: "2026-01-01T00:00:00.000Z" };
  const newer: Integration = { ...sample, integrationId: "int-2", createdAt: "2026-01-03T00:00:00.000Z" };
  const inactive: Integration = { ...sample, integrationId: "int-3", createdAt: "2026-01-02T00:00:00.000Z", status: "INACTIVE" };
  const otherCompany: Integration = { ...sample, integrationId: "int-4", companyId: "company-2" };

  await repository.create(older);
  await repository.create(newer);
  await repository.create(inactive);
  await repository.create(otherCompany);

  const page1 = await repository.listByCompany("company-1", { page: 1, limit: 2 });
  assert.equal(page1.total, 3);
  assert.deepEqual(
    page1.items.map((i) => i.integrationId),
    ["int-2", "int-3"]
  );

  const page2 = await repository.listByCompany("company-1", { page: 2, limit: 2 });
  assert.deepEqual(
    page2.items.map((i) => i.integrationId),
    ["int-1"]
  );

  const activeOnly = await repository.listByCompany("company-1", { page: 1, limit: 10, status: "PENDING" });
  assert.deepEqual(
    activeOnly.items.map((i) => i.integrationId),
    ["int-2", "int-1"]
  );
});

test("listSyncableAcrossCompanies() returns ACTIVE and FAILED integrations from every company", async () => {
  const collection = new FakeCollection();
  const repository = new FirestoreIntegrationRepository(fakeClient(collection), passthroughCipher);

  await repository.create({ ...sample, integrationId: "int-active-1", companyId: "company-1", status: "ACTIVE" });
  await repository.create({ ...sample, integrationId: "int-active-2", companyId: "company-2", status: "ACTIVE" });
  await repository.create({ ...sample, integrationId: "int-failed", companyId: "company-3", status: "FAILED" });

  const syncable = await repository.listSyncableAcrossCompanies();

  assert.deepEqual(
    syncable.map((integration) => integration.integrationId).sort(),
    ["int-active-1", "int-active-2", "int-failed"]
  );
});

test("listSyncableAcrossCompanies() excludes PENDING and INACTIVE integrations", async () => {
  const collection = new FakeCollection();
  const repository = new FirestoreIntegrationRepository(fakeClient(collection), passthroughCipher);

  await repository.create({ ...sample, integrationId: "int-active", status: "ACTIVE" });
  await repository.create({ ...sample, integrationId: "int-pending", status: "PENDING" });
  await repository.create({ ...sample, integrationId: "int-inactive", status: "INACTIVE" });

  const syncable = await repository.listSyncableAcrossCompanies();

  assert.deepEqual(
    syncable.map((integration) => integration.integrationId),
    ["int-active"]
  );
});

test("listSyncableAcrossCompanies() preserves each document's own tenant identifiers", async () => {
  const collection = new FakeCollection();
  const repository = new FirestoreIntegrationRepository(fakeClient(collection), passthroughCipher);

  await repository.create({ ...sample, integrationId: "int-1", companyId: "company-1", status: "ACTIVE" });
  await repository.create({ ...sample, integrationId: "int-2", companyId: "company-2", status: "FAILED" });

  const syncable = await repository.listSyncableAcrossCompanies();

  assert.deepEqual(
    syncable.map((integration) => [integration.companyId, integration.integrationId]).sort(),
    [
      ["company-1", "int-1"],
      ["company-2", "int-2"]
    ]
  );
});

test("listSyncableAcrossCompanies() decrypts credentials like every other read", async () => {
  const collection = new FakeCollection();
  const repository = new FirestoreIntegrationRepository(fakeClient(collection), passthroughCipher);

  await repository.create({ ...sample, integrationId: "int-1", status: "ACTIVE" });

  const [syncable] = await repository.listSyncableAcrossCompanies();

  assert.deepEqual(syncable!.credentials, { bearerToken: "secret-token" });
});

test("listSyncableAcrossCompanies() returns an empty list when nothing is syncable", async () => {
  const collection = new FakeCollection();
  const repository = new FirestoreIntegrationRepository(fakeClient(collection), passthroughCipher);

  await repository.create({ ...sample, integrationId: "int-pending", status: "PENDING" });

  assert.deepEqual(await repository.listSyncableAcrossCompanies(), []);
});

import assert from "node:assert/strict";
import test from "node:test";

import type { CredentialsCipher } from "../src/infrastructure/crypto/credentials-cipher.js";
import {
  FirestoreIntegrationRepository,
  type IntegrationFirestoreClient
} from "../src/infrastructure/firestore/repository/integration.repository.js";
import type { Integration } from "../src/modules/integrations/domain/entities/integration.entity.js";
import type {
  IntegrationRepository,
  ListIntegrationsFilter,
  ListIntegrationsResult
} from "../src/modules/integrations/domain/repository/integration.repository.js";
import { createIntegrationRequestSchema } from "../src/modules/integrations/dto/create-integration.request.js";
import { toIntegrationResponse } from "../src/modules/integrations/dto/integration.response.js";
import { updateIntegrationRequestSchema } from "../src/modules/integrations/dto/update-integration.request.js";
import { CreateIntegrationUseCase } from "../src/modules/integrations/usecase/create-integration.usecase.js";
import { UpdateIntegrationUseCase } from "../src/modules/integrations/usecase/update-integration.usecase.js";
import { FakeFirestore } from "./helpers/firestore.js";

/* ------------------------------------------------------------------- fixtures */

const passthroughCipher: CredentialsCipher = {
  encrypt: (payload) => `encrypted(${JSON.stringify(payload)})`,
  decrypt: (payload) => JSON.parse(payload.replace(/^encrypted\(/, "").replace(/\)$/, "")) as Record<string, string>
};

const validBody = {
  applicationName: "Inventory ERP",
  applicationType: "INVENTORY" as const,
  baseApiUrl: "https://inventory.customer.com/api",
  swaggerUrl: "https://inventory.customer.com/swagger.json",
  authenticationType: "NONE" as const,
  injectSettings: false
};

class InMemoryIntegrationRepository implements IntegrationRepository {
  public readonly stored: Integration[] = [];

  public async create(integration: Integration): Promise<void> {
    this.stored.push(integration);
  }

  public async update(integration: Integration): Promise<void> {
    // Replace, so a second read sees the updated row rather than the original.
    const index = this.stored.findIndex((row) => row.integrationId === integration.integrationId);

    if (index === -1) {
      this.stored.push(integration);
      return;
    }

    this.stored[index] = integration;
  }

  public async findById(companyId: string, integrationId: string): Promise<Integration | null> {
    return this.stored.find((row) => row.companyId === companyId && row.integrationId === integrationId) ?? null;
  }

  public async findByApplicationName(): Promise<Integration | null> {
    return null;
  }

  public async listByCompany(_companyId: string, _filter: ListIntegrationsFilter): Promise<ListIntegrationsResult> {
    return { items: [], total: 0 };
  }

  public async listSyncableAcrossCompanies(): Promise<Integration[]> {
    return [];
  }

  public async findAllowedOriginsByApplicationId(): Promise<string[] | null> {
    return null;
  }
}

/* ------------------------------------------------- Milestone 42: DTO validation */

test("allowedOrigins is optional on create", () => {
  assert.equal(createIntegrationRequestSchema.safeParse(validBody).success, true);
});

test("a valid origin list is accepted on create", () => {
  const result = createIntegrationRequestSchema.safeParse({
    ...validBody,
    allowedOrigins: ["https://shop.customer.com", "http://localhost:5173"]
  });

  assert.equal(result.success, true);
});

test("a malformed origin is rejected on create and on update", () => {
  for (const origin of ["https://shop.customer.com/", "not-a-url", "null", "ftp://shop.customer.com"]) {
    assert.equal(
      createIntegrationRequestSchema.safeParse({ ...validBody, allowedOrigins: [origin] }).success,
      false,
      `create: ${origin}`
    );

    assert.equal(
      updateIntegrationRequestSchema.safeParse({ allowedOrigins: [origin] }).success,
      false,
      `update: ${origin}`
    );
  }
});

test("an empty allowedOrigins array is a valid, meaningful value", () => {
  // It is how an owner revokes browser access without deleting the integration.
  assert.equal(updateIntegrationRequestSchema.safeParse({ allowedOrigins: [] }).success, true);
});

test("the request schema is still strict, so an unknown field is refused", () => {
  assert.equal(
    createIntegrationRequestSchema.safeParse({ ...validBody, allowedOrigin: ["https://a.test"] }).success,
    false
  );
});

/* --------------------------------------------------------------- use cases */

test("creating without allowedOrigins stores the closed state, not an open one", async () => {
  const repository = new InMemoryIntegrationRepository();
  const useCase = new CreateIntegrationUseCase(repository);

  const integration = await useCase.execute({
    companyId: "company-1",
    userId: "user-1",
    ...validBody,
    credentials: null,
    settingsPath: null
  });

  assert.deepEqual(integration.allowedOrigins, []);
});

test("create normalises the stored list", async () => {
  const repository = new InMemoryIntegrationRepository();
  const useCase = new CreateIntegrationUseCase(repository);

  const integration = await useCase.execute({
    companyId: "company-1",
    userId: "user-1",
    ...validBody,
    allowedOrigins: [" https://shop.customer.com ", "https://shop.customer.com", ""],
    credentials: null,
    settingsPath: null
  });

  assert.deepEqual(integration.allowedOrigins, ["https://shop.customer.com"]);
});

test("update replaces the list rather than merging, so an origin can be revoked", async () => {
  const repository = new InMemoryIntegrationRepository();

  await repository.create({
    integrationId: "int-1",
    companyId: "company-1",
    applicationName: "Inventory ERP",
    applicationType: "INVENTORY",
    baseApiUrl: "https://inventory.customer.com/api",
    swaggerUrl: "https://inventory.customer.com/swagger.json",
    allowedOrigins: ["https://old.customer.com", "https://shop.customer.com"],
    authenticationType: "NONE",
    credentials: null,
    injectSettings: false,
    settingsPath: null,
    swaggerHash: null,
    status: "ACTIVE",
    lastSyncedAt: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z"
  });

  const useCase = new UpdateIntegrationUseCase(repository);

  const revoked = await useCase.execute({
    companyId: "company-1",
    userId: "user-1",
    integrationId: "int-1",
    allowedOrigins: ["https://shop.customer.com"]
  });

  assert.deepEqual(revoked.allowedOrigins, ["https://shop.customer.com"]);

  // An update that does not mention the field leaves it alone.
  const untouched = await useCase.execute({
    companyId: "company-1",
    userId: "user-1",
    integrationId: "int-1",
    applicationName: "Renamed"
  });

  assert.deepEqual(untouched.allowedOrigins, ["https://shop.customer.com"]);
});

test("the response DTO exposes allowedOrigins and still hides credentials", () => {
  const response = toIntegrationResponse({
    integrationId: "int-1",
    companyId: "company-1",
    applicationName: "Inventory ERP",
    applicationType: "INVENTORY",
    baseApiUrl: "https://inventory.customer.com/api",
    swaggerUrl: "https://inventory.customer.com/swagger.json",
    allowedOrigins: ["https://shop.customer.com"],
    authenticationType: "BEARER",
    credentials: { bearerToken: "secret" },
    injectSettings: false,
    settingsPath: null,
    swaggerHash: null,
    status: "ACTIVE",
    lastSyncedAt: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z"
  });

  assert.deepEqual(response.allowedOrigins, ["https://shop.customer.com"]);
  assert.equal(response.hasCredentials, true);
  assert.equal("credentials" in response, false);
});

/* --------------------------------------------------- repository compatibility */

const firestoreClientFor = (store: FakeFirestore): IntegrationFirestoreClient =>
  ({ collection: (name: string) => store.collection(name) }) as unknown as IntegrationFirestoreClient;

test("an integration stored before Milestone 42 reads back as the closed state", async () => {
  // The field simply does not exist on those documents. Reading it as undefined
  // would put undefined into a string[]; reading it as "unrestricted" would
  // silently open every existing customer to every website.
  const store = new FakeFirestore();

  store.seed("integrations", "int-legacy", {
    integrationId: "int-legacy",
    companyId: "company-1",
    applicationName: "Legacy",
    applicationType: "OTHER",
    baseApiUrl: "https://legacy.customer.com/api",
    swaggerUrl: "https://legacy.customer.com/swagger.json",
    authenticationType: "NONE",
    credentials: null,
    injectSettings: false,
    settingsPath: null,
    swaggerHash: null,
    status: "ACTIVE",
    lastSyncedAt: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z"
  });

  const repository = new FirestoreIntegrationRepository(firestoreClientFor(store), passthroughCipher);

  const found = await repository.findById("company-1", "int-legacy");

  assert.deepEqual(found?.allowedOrigins, []);
  assert.deepEqual(await repository.findAllowedOriginsByApplicationId("int-legacy"), []);
});

test("findAllowedOriginsByApplicationId returns the list, and null for an unknown id", async () => {
  const store = new FakeFirestore();

  store.seed("integrations", "int-1", {
    integrationId: "int-1",
    companyId: "company-1",
    allowedOrigins: ["https://shop.customer.com"]
  });

  const repository = new FirestoreIntegrationRepository(firestoreClientFor(store), passthroughCipher);

  assert.deepEqual(await repository.findAllowedOriginsByApplicationId("int-1"), ["https://shop.customer.com"]);
  assert.equal(await repository.findAllowedOriginsByApplicationId("int-missing"), null);
});

test("a stored non-array is treated as the closed state rather than trusted", async () => {
  const store = new FakeFirestore();

  store.seed("integrations", "int-1", { integrationId: "int-1", companyId: "company-1", allowedOrigins: "*" });

  const repository = new FirestoreIntegrationRepository(firestoreClientFor(store), passthroughCipher);

  assert.deepEqual(await repository.findAllowedOriginsByApplicationId("int-1"), []);
});

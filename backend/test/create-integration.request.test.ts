import assert from "node:assert/strict";
import test from "node:test";

import { createIntegrationRequestSchema } from "../src/modules/integrations/dto/create-integration.request.js";

const validBase = {
  applicationName: "Inventory ERP",
  applicationType: "INVENTORY",
  baseApiUrl: "https://inventory.company.com/api",
  swaggerUrl: "https://inventory.company.com/swagger.json",
  injectSettings: false
};

test("accepts a valid NONE-auth payload", () => {
  const result = createIntegrationRequestSchema.safeParse({ ...validBase, authenticationType: "NONE" });

  assert.equal(result.success, true);
});

test("accepts a valid BEARER-auth payload with matching credentials", () => {
  const result = createIntegrationRequestSchema.safeParse({
    ...validBase,
    authenticationType: "BEARER",
    credentials: { bearerToken: "secret-token" }
  });

  assert.equal(result.success, true);
});

test("rejects BEARER auth without credentials", () => {
  const result = createIntegrationRequestSchema.safeParse({ ...validBase, authenticationType: "BEARER" });

  assert.equal(result.success, false);
});

test("rejects credentials provided alongside authenticationType NONE", () => {
  const result = createIntegrationRequestSchema.safeParse({
    ...validBase,
    authenticationType: "NONE",
    credentials: { bearerToken: "should-not-be-here" }
  });

  assert.equal(result.success, false);
});

test("rejects API_KEY credentials missing headerName", () => {
  const result = createIntegrationRequestSchema.safeParse({
    ...validBase,
    authenticationType: "API_KEY",
    credentials: { apiKey: "key-123" }
  });

  assert.equal(result.success, false);
});

test("accepts a valid OAUTH2-auth payload", () => {
  const result = createIntegrationRequestSchema.safeParse({
    ...validBase,
    authenticationType: "OAUTH2",
    credentials: { clientId: "client", clientSecret: "secret", tokenUrl: "https://auth.company.com/token" }
  });

  assert.equal(result.success, true);
});

test("requires settingsPath when injectSettings is true", () => {
  const result = createIntegrationRequestSchema.safeParse({
    ...validBase,
    authenticationType: "NONE",
    injectSettings: true
  });

  assert.equal(result.success, false);
});

test("accepts injectSettings true with a settingsPath", () => {
  const result = createIntegrationRequestSchema.safeParse({
    ...validBase,
    authenticationType: "NONE",
    injectSettings: true,
    settingsPath: "/settings/ai-copilot"
  });

  assert.equal(result.success, true);
});

test("rejects an invalid applicationType enum value", () => {
  const result = createIntegrationRequestSchema.safeParse({
    ...validBase,
    applicationType: "NOT_A_REAL_TYPE",
    authenticationType: "NONE"
  });

  assert.equal(result.success, false);
});

test("rejects a non-URL baseApiUrl", () => {
  const result = createIntegrationRequestSchema.safeParse({
    ...validBase,
    baseApiUrl: "not-a-url",
    authenticationType: "NONE"
  });

  assert.equal(result.success, false);
});

test("rejects unknown top-level fields", () => {
  const result = createIntegrationRequestSchema.safeParse({
    ...validBase,
    authenticationType: "NONE",
    unexpectedField: "abc"
  });

  assert.equal(result.success, false);
});

test("rejects missing required fields", () => {
  const result = createIntegrationRequestSchema.safeParse({ authenticationType: "NONE" });

  assert.equal(result.success, false);
});

import assert from "node:assert/strict";
import test from "node:test";

import {
  integrationCredentialsEncryptionKeySchema,
  mainAppJwtSecretSchema,
  productionSecretIssues,
  type ProductionSecretEnvironment
} from "../src/config/secrets.js";

/**
 * Milestone 34 — production secret validation.
 *
 * Validated without importing `config/env.ts`, which exits the process on
 * invalid configuration — the `config/storage.ts` and `config/queue.ts`
 * precedent, and the reason this rule lives in its own module at all.
 */

const KEY = Buffer.alloc(32).toString("base64");

const environment = (overrides: Partial<ProductionSecretEnvironment> = {}): ProductionSecretEnvironment => ({
  NODE_ENV: "production",
  MAIN_APP_JWT_SECRET: "a-main-application-secret",
  INTEGRATION_CREDENTIALS_ENCRYPTION_KEY: KEY,
  ...overrides
});

const variables = (source: ProductionSecretEnvironment): string[] =>
  productionSecretIssues(source).map((issue) => issue.variable);

/* ----------------------------------------------------------- in production */

test("a complete production environment raises nothing", () => {
  assert.deepEqual(productionSecretIssues(environment()), []);
});

test("each secret is required in production on its own", () => {
  assert.deepEqual(variables(environment({ MAIN_APP_JWT_SECRET: undefined })), ["MAIN_APP_JWT_SECRET"]);
  assert.deepEqual(variables(environment({ INTEGRATION_CREDENTIALS_ENCRYPTION_KEY: undefined })), [
    "INTEGRATION_CREDENTIALS_ENCRYPTION_KEY"
  ]);
});

test("both missing are reported together, not one at a time", () => {
  // A deployer fixing one variable per restart is the failure mode this avoids.
  assert.deepEqual(variables(environment({ MAIN_APP_JWT_SECRET: undefined, INTEGRATION_CREDENTIALS_ENCRYPTION_KEY: undefined })), [
    "MAIN_APP_JWT_SECRET",
    "INTEGRATION_CREDENTIALS_ENCRYPTION_KEY"
  ]);
});

test("present-but-blank counts as missing", () => {
  // `SECRET=` in an env file, or a whitespace-only value from a secret manager,
  // is exactly as unusable as an unset variable and must fail the same way.
  for (const blank of ["", "   ", "\t"]) {
    assert.deepEqual(variables(environment({ MAIN_APP_JWT_SECRET: blank })), ["MAIN_APP_JWT_SECRET"], JSON.stringify(blank));
  }
});

/* ------------------------------------------- outside production, unchanged */

test("development and test are unaffected, which is what keeps the suite green", () => {
  for (const nodeEnv of ["development", "test"]) {
    assert.deepEqual(
      productionSecretIssues({ NODE_ENV: nodeEnv, MAIN_APP_JWT_SECRET: undefined, INTEGRATION_CREDENTIALS_ENCRYPTION_KEY: undefined }),
      [],
      nodeEnv
    );
  }
});

/* ------------------------------------------------------- messages are safe */

test("every message names the variable and never its value", () => {
  const secret = "super-secret-value";
  const issues = productionSecretIssues(environment({ MAIN_APP_JWT_SECRET: undefined, INTEGRATION_CREDENTIALS_ENCRYPTION_KEY: secret }));

  for (const issue of issues) {
    assert.ok(issue.message.includes(issue.variable), "the message must name the variable");
    assert.ok(issue.message.includes("production"), "the message must say why it is required now");
    assert.ok(!issue.message.includes(secret), "a message must never carry a value");
  }
});

/* ------------------------------------ the field schemas are otherwise intact */

test("both fields stay optional at the field level", () => {
  assert.equal(mainAppJwtSecretSchema.safeParse(undefined).success, true);
  assert.equal(integrationCredentialsEncryptionKeySchema.safeParse(undefined).success, true);
});

test("the 32-byte key rule still applies wherever the key is set at all", () => {
  // Unchanged by this milestone, and deliberately not conditional on NODE_ENV:
  // a key that cannot be used is a configuration error in every environment.
  assert.equal(integrationCredentialsEncryptionKeySchema.safeParse(KEY).success, true);
  assert.equal(integrationCredentialsEncryptionKeySchema.safeParse(Buffer.alloc(16).toString("base64")).success, false);
  assert.equal(integrationCredentialsEncryptionKeySchema.safeParse("not-base64-32-bytes").success, false);

  const failure = integrationCredentialsEncryptionKeySchema.safeParse("short");
  assert.equal(failure.success, false);
  assert.match(failure.error!.issues[0]!.message, /base64-encoded 32-byte key/);
});

test("a blank JWT secret is rejected by the field schema too", () => {
  assert.equal(mainAppJwtSecretSchema.safeParse("").success, false);
  assert.equal(mainAppJwtSecretSchema.safeParse("a-secret").success, true);
});

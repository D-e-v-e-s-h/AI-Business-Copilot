import assert from "node:assert/strict";
import test from "node:test";

import { updateIntegrationRequestSchema } from "../src/modules/integrations/dto/update-integration.request.js";

test("rejects an empty payload", () => {
  const result = updateIntegrationRequestSchema.safeParse({});

  assert.equal(result.success, false);
});

test("accepts a single-field partial update", () => {
  const result = updateIntegrationRequestSchema.safeParse({ applicationName: "New Name" });

  assert.equal(result.success, true);
});

test("accepts changing authenticationType together with matching credentials", () => {
  const result = updateIntegrationRequestSchema.safeParse({
    authenticationType: "BEARER",
    credentials: { bearerToken: "new-token" }
  });

  assert.equal(result.success, true);
});

test("rejects credentials provided without authenticationType", () => {
  const result = updateIntegrationRequestSchema.safeParse({ credentials: { bearerToken: "orphaned" } });

  assert.equal(result.success, false);
});

test("rejects authenticationType changed to a type whose credentials shape does not match", () => {
  const result = updateIntegrationRequestSchema.safeParse({
    authenticationType: "API_KEY",
    credentials: { bearerToken: "wrong-shape" }
  });

  assert.equal(result.success, false);
});

test("rejects unknown top-level fields", () => {
  const result = updateIntegrationRequestSchema.safeParse({ applicationName: "Name", unexpectedField: "abc" });

  assert.equal(result.success, false);
});

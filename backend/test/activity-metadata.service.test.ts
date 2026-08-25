import assert from "node:assert/strict";
import test from "node:test";

import {
  MAX_ACTIVITY_METADATA_ARRAY_LENGTH,
  MAX_ACTIVITY_METADATA_KEYS,
  MAX_ACTIVITY_METADATA_STRING_LENGTH,
  sanitizeActivityMetadata
} from "../src/modules/activity-logs/domain/services/activity-metadata.service.js";

/**
 * Milestone 20 decision D4: metadata must be safe and bounded. The call sites
 * are the primary control; this is the enforcement layer that stops a future
 * one from widening what reaches Firestore by accident.
 */

test("keeps the safe primitive shapes a trigger site actually passes", () => {
  assert.deepEqual(
    sanitizeActivityMetadata({
      applicationName: "Inventory ERP",
      toolCount: 12,
      isEnabled: false,
      previousStatus: null,
      updatedFields: ["reportTime", "timezone"]
    }),
    {
      applicationName: "Inventory ERP",
      toolCount: 12,
      isEnabled: false,
      previousStatus: null,
      updatedFields: ["reportTime", "timezone"]
    }
  );
});

test("undefined metadata becomes an empty object rather than an absent field", () => {
  assert.deepEqual(sanitizeActivityMetadata(undefined), {});
  assert.deepEqual(sanitizeActivityMetadata({}), {});
});

test("drops keys whose name suggests a secret, whatever the value", () => {
  const sanitized = sanitizeActivityMetadata({
    credentials: "super-secret",
    apiKey: "sk-live-123",
    api_key: "sk-live-123",
    accessToken: "eyJhbGciOi",
    authorization: "Bearer eyJ",
    password: "hunter2",
    clientSecret: "shhh",
    sessionId: "sess-1",
    privateKey: "-----BEGIN",
    cookie: "sid=abc",
    signature: "abc123",
    applicationName: "Inventory ERP"
  });

  assert.deepEqual(sanitized, { applicationName: "Inventory ERP" });
});

test("does not drop legitimate operational context that merely looks adjacent", () => {
  // An over-broad pattern (a bare "auth") would swallow these, which teaches
  // call sites to route around the sanitizer instead of trusting it.
  const sanitized = sanitizeActivityMetadata({
    authenticationType: "BEARER",
    tooling: "swagger",
    status: "ACTIVE"
  });

  assert.deepEqual(sanitized, { authenticationType: "BEARER", tooling: "swagger", status: "ACTIVE" });
});

test("drops nested objects, so a raw API response or credential bag cannot pass", () => {
  const sanitized = sanitizeActivityMetadata({
    response: { data: [{ id: 1, price: 9.99 }], meta: { total: 1 } },
    creds: { type: "BEARER", value: "eyJ" },
    applicationId: "app-1"
  });

  assert.deepEqual(sanitized, { applicationId: "app-1" });
});

test("drops values that are neither primitives nor string arrays", () => {
  const sanitized = sanitizeActivityMetadata({
    when: new Date("2026-08-25T00:00:00.000Z"),
    buffer: Buffer.from("secret"),
    callback: () => "nope",
    nested: [["a"], ["b"]],
    mixed: ["a", 1],
    keep: "yes"
  });

  assert.deepEqual(sanitized, { keep: "yes" });
});

test("drops non-finite numbers, which Firestore rejects and which mean nothing to a reader", () => {
  assert.deepEqual(sanitizeActivityMetadata({ a: Number.NaN, b: Infinity, c: -Infinity, d: 0 }), { d: 0 });
});

test("truncates long strings instead of rejecting them", () => {
  const sanitized = sanitizeActivityMetadata({ applicationName: "x".repeat(500) });

  assert.equal((sanitized.applicationName as string).length, MAX_ACTIVITY_METADATA_STRING_LENGTH);
});

test("bounds array length and truncates the strings inside it", () => {
  const updatedFields = Array.from({ length: 50 }, () => "y".repeat(300));
  const sanitized = sanitizeActivityMetadata({ updatedFields });
  const result = sanitized.updatedFields as string[];

  assert.equal(result.length, MAX_ACTIVITY_METADATA_ARRAY_LENGTH);
  assert.equal(result[0]?.length, MAX_ACTIVITY_METADATA_STRING_LENGTH);
});

test("bounds the number of keys", () => {
  const wide = Object.fromEntries(Array.from({ length: 40 }, (_value, index) => [`key${index}`, index]));
  const sanitized = sanitizeActivityMetadata(wide);

  assert.equal(Object.keys(sanitized).length, MAX_ACTIVITY_METADATA_KEYS);
});

test("sanitizing never throws, because it runs inside the best-effort logging path", () => {
  // Raising here would turn a metadata mistake into noise on a business
  // operation that has already succeeded (decision D5).
  assert.doesNotThrow(() => sanitizeActivityMetadata({ "": "blank key", weird: Symbol("s") as unknown as string }));
  assert.deepEqual(sanitizeActivityMetadata({ "": "blank key" }), {});
});

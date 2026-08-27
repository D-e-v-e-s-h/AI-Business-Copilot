import assert from "node:assert/strict";
import test from "node:test";

import { firebaseStorageBucketSchema, resolveStorageConfig } from "../src/config/storage.js";

/**
 * Validated without importing `config/env.ts`, which exits the process on
 * invalid configuration — the same reason `whatsapp.config.test.ts` and
 * `embedding.config.test.ts` test their schemas directly.
 */

test("a plain bucket name is accepted", () => {
  assert.equal(firebaseStorageBucketSchema.parse("my-project.firebasestorage.app"), "my-project.firebasestorage.app");
  assert.equal(firebaseStorageBucketSchema.parse("  my-project.appspot.com  "), "my-project.appspot.com");
});

test("the bucket is required — unlike the WhatsApp credentials, it is not opt-in", () => {
  // "Store Report is a required step and cannot proceed without a configured
  // storage bucket", and delivery is gated behind storage, so an unconfigured
  // deployment could not produce a report at all. Failing at startup with a
  // named variable beats failing every morning inside a worker.
  assert.equal(firebaseStorageBucketSchema.safeParse(undefined).success, false);
  assert.equal(firebaseStorageBucketSchema.safeParse("").success, false);
  assert.equal(firebaseStorageBucketSchema.safeParse("   ").success, false);
});

test("a URL is rejected with a message that says what to paste instead", () => {
  for (const value of ["gs://my-project.appspot.com", "https://my-project.firebasestorage.app"]) {
    const result = firebaseStorageBucketSchema.safeParse(value);

    assert.equal(result.success, false);
    assert.match(result.error?.issues[0]?.message ?? "", /bucket name, not a URL/);
  }
});

test("a bucket with a path is rejected", () => {
  const result = firebaseStorageBucketSchema.safeParse("my-project.appspot.com/reports");

  assert.equal(result.success, false);
  assert.match(result.error?.issues[0]?.message ?? "", /without a path/);
});

test("resolveStorageConfig reads the validated value", () => {
  assert.deepEqual(resolveStorageConfig({ FIREBASE_STORAGE_BUCKET: "my-project.appspot.com" }), {
    bucket: "my-project.appspot.com"
  });
});

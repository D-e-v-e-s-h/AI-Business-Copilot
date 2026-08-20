import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";

import { AesGcmCredentialsCipher } from "../src/infrastructure/crypto/credentials-cipher.js";

const testKey = randomBytes(32).toString("base64");

test("round-trips a credentials payload through encrypt/decrypt", () => {
  const cipher = new AesGcmCredentialsCipher(testKey);
  const payload = { bearerToken: "super-secret-value" };

  const encrypted = cipher.encrypt(payload);
  const decrypted = cipher.decrypt(encrypted);

  assert.deepEqual(decrypted, payload);
  assert.notEqual(encrypted, JSON.stringify(payload));
});

test("produces different ciphertext for the same payload on each call (random IV)", () => {
  const cipher = new AesGcmCredentialsCipher(testKey);
  const payload = { apiKey: "key-123", headerName: "x-api-key" };

  const first = cipher.encrypt(payload);
  const second = cipher.encrypt(payload);

  assert.notEqual(first, second);
  assert.deepEqual(cipher.decrypt(first), payload);
  assert.deepEqual(cipher.decrypt(second), payload);
});

test("throws when constructed with a key that is not 32 bytes", () => {
  assert.throws(() => new AesGcmCredentialsCipher(Buffer.from("too-short").toString("base64")));
});

test("throws when decrypting a payload tampered with (auth tag mismatch)", () => {
  const cipher = new AesGcmCredentialsCipher(testKey);
  const encrypted = cipher.encrypt({ bearerToken: "secret" });
  const tampered = `${encrypted.slice(0, -4)}abcd`;

  assert.throws(() => cipher.decrypt(tampered));
});

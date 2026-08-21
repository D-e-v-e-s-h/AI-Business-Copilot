import assert from "node:assert/strict";
import test from "node:test";

import { applicationIdParamsSchema } from "../src/modules/chat/dto/application-id.params.js";
import { sendMessageRequestSchema } from "../src/modules/chat/dto/send-message.request.js";

test("accepts a valid message", () => {
  const result = sendMessageRequestSchema.safeParse({ message: "What is my order status?" });

  assert.equal(result.success, true);
});

test("rejects an empty message", () => {
  assert.equal(sendMessageRequestSchema.safeParse({ message: "" }).success, false);
  assert.equal(sendMessageRequestSchema.safeParse({ message: "   " }).success, false);
});

test("rejects a missing message field", () => {
  assert.equal(sendMessageRequestSchema.safeParse({}).success, false);
});

test("rejects a non-string message", () => {
  assert.equal(sendMessageRequestSchema.safeParse({ message: 12345 }).success, false);
});

test("rejects a message longer than 4000 characters", () => {
  const result = sendMessageRequestSchema.safeParse({ message: "a".repeat(4001) });

  assert.equal(result.success, false);
});

test("rejects unknown top-level fields", () => {
  const result = sendMessageRequestSchema.safeParse({ message: "hi", companyId: "attacker-supplied" });

  assert.equal(result.success, false);
});

test("accepts a valid applicationId route param", () => {
  assert.equal(applicationIdParamsSchema.safeParse({ applicationId: "app-1" }).success, true);
});

test("rejects an empty applicationId route param", () => {
  assert.equal(applicationIdParamsSchema.safeParse({ applicationId: "" }).success, false);
});

test("rejects unknown fields on the applicationId params", () => {
  assert.equal(applicationIdParamsSchema.safeParse({ applicationId: "app-1", extra: "x" }).success, false);
});

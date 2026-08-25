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

test("conversationId is optional — omitting it starts a new conversation", () => {
  const result = sendMessageRequestSchema.safeParse({ message: "hi" });

  assert.equal(result.success, true);
  assert.equal(result.success && result.data.conversationId, undefined);
});

test("accepts a conversationId to continue an existing conversation", () => {
  const result = sendMessageRequestSchema.safeParse({ message: "hi", conversationId: "conv-1" });

  assert.equal(result.success, true);
  assert.equal(result.success && result.data.conversationId, "conv-1");
});

test("rejects an empty, whitespace-only, or non-string conversationId", () => {
  assert.equal(sendMessageRequestSchema.safeParse({ message: "hi", conversationId: "" }).success, false);
  assert.equal(sendMessageRequestSchema.safeParse({ message: "hi", conversationId: "   " }).success, false);
  assert.equal(sendMessageRequestSchema.safeParse({ message: "hi", conversationId: 42 }).success, false);
  assert.equal(sendMessageRequestSchema.safeParse({ message: "hi", conversationId: null }).success, false);
});

test("a conversationId is trimmed like every other id", () => {
  const result = sendMessageRequestSchema.safeParse({ message: "hi", conversationId: "  conv-1  " });

  assert.equal(result.success && result.data.conversationId, "conv-1");
});

test("rejects a userId supplied alongside a conversationId (ownership is never client-supplied)", () => {
  const result = sendMessageRequestSchema.safeParse({ message: "hi", conversationId: "conv-1", userId: "user-2" });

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

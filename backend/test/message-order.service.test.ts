import assert from "node:assert/strict";
import test from "node:test";

import {
  compareMessagesChronologically,
  timestampAfter
} from "../src/modules/chat/message/domain/services/message-order.service.js";
import { aMessage } from "./helpers/chat-store.js";

test("messages sort oldest first by createdAt", () => {
  const messages = [
    aMessage({ messageId: "c", createdAt: "2026-08-20T10:00:02.000Z" }),
    aMessage({ messageId: "a", createdAt: "2026-08-20T10:00:00.000Z" }),
    aMessage({ messageId: "b", createdAt: "2026-08-20T10:00:01.000Z" })
  ];

  assert.deepEqual(
    [...messages].sort(compareMessagesChronologically).map((message) => message.messageId),
    ["a", "b", "c"]
  );
});

test("messages written in the same millisecond fall back to messageId, deterministically", () => {
  const sameInstant = "2026-08-20T10:00:00.000Z";
  const messages = [
    aMessage({ messageId: "m-2", createdAt: sameInstant }),
    aMessage({ messageId: "m-1", createdAt: sameInstant })
  ];

  const first = [...messages].sort(compareMessagesChronologically).map((message) => message.messageId);
  const second = [...messages].reverse().sort(compareMessagesChronologically).map((message) => message.messageId);

  assert.deepEqual(first, ["m-1", "m-2"]);
  assert.deepEqual(first, second, "input order must not affect the result");
});

test("timestampAfter keeps a later 'now' unchanged", () => {
  assert.equal(timestampAfter("2026-08-20T10:00:00.000Z", "2026-08-20T10:00:05.000Z"), "2026-08-20T10:00:05.000Z");
});

test("timestampAfter advances past an equal or earlier instant", () => {
  const previous = "2026-08-20T10:00:00.000Z";

  assert.equal(timestampAfter(previous, previous), "2026-08-20T10:00:00.001Z");
  assert.equal(timestampAfter(previous, "2026-08-20T09:59:59.000Z"), "2026-08-20T10:00:00.001Z");
});

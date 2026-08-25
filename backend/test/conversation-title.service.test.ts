import assert from "node:assert/strict";
import test from "node:test";

import {
  MAX_CONVERSATION_TITLE_LENGTH,
  buildConversationTitle
} from "../src/modules/chat/conversation/domain/services/conversation-title.service.js";

test("a short first message becomes the title verbatim", () => {
  assert.equal(buildConversationTitle("Which products are low in stock?"), "Which products are low in stock?");
});

test("surrounding and repeated whitespace is normalised", () => {
  assert.equal(buildConversationTitle("  How   many\norders\tare pending? "), "How many orders are pending?");
});

test("a long message is truncated at a word boundary and marked as truncated", () => {
  const title = buildConversationTitle(
    "Please show me every product that is currently below its minimum stock level across all warehouses"
  );

  assert.ok(title.length <= MAX_CONVERSATION_TITLE_LENGTH, `title was ${title.length} characters`);
  assert.ok(title.endsWith("…"));
  assert.doesNotMatch(title, / …$/, "the cut must not leave a dangling space before the ellipsis");
  assert.ok("Please show me every product that is currently below its minimum stock level across all warehouses".startsWith(title.slice(0, -1)));
});

test("a single very long word is still cut to the limit", () => {
  const title = buildConversationTitle("x".repeat(200));

  assert.ok(title.length <= MAX_CONVERSATION_TITLE_LENGTH);
  assert.ok(title.endsWith("…"));
});

test("a message exactly at the limit is not truncated", () => {
  const message = "a".repeat(MAX_CONVERSATION_TITLE_LENGTH);

  assert.equal(buildConversationTitle(message), message);
});

test("the title is deterministic — the same message always yields the same title", () => {
  const message = "Show me the top selling products for last month across every category we sell";

  assert.equal(buildConversationTitle(message), buildConversationTitle(message));
});

test("a whitespace-only message falls back rather than producing an empty title", () => {
  assert.equal(buildConversationTitle("   \n  "), "New conversation");
});

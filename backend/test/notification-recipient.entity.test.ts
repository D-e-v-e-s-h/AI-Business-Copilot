import assert from "node:assert/strict";
import test from "node:test";

import { computeRecipientId } from "../src/modules/notification-recipients/domain/entities/notification-recipient.entity.js";

/**
 * Milestone 25 — the deterministic identity that makes observation idempotent.
 *
 * Observation runs on every authenticated request, on however many application
 * instances are deployed, so the id is what stops two concurrent first-sightings
 * of one user from creating two directory documents — and therefore two
 * notifications per system event for that user, forever.
 */

test("the same company and user always produce the same recipientId", () => {
  assert.equal(computeRecipientId("cmp_001", "usr_001"), computeRecipientId("cmp_001", "usr_001"));
});

test("recipientIds are prefixed and of a stable shape", () => {
  const id = computeRecipientId("cmp_001", "usr_001");

  assert.match(id, /^recipient_[0-9a-f]{32}$/);
});

test("the same userId at two companies never shares a recipientId", () => {
  assert.notEqual(computeRecipientId("cmp_001", "usr_001"), computeRecipientId("cmp_002", "usr_001"));
});

test("two users of one company never share a recipientId", () => {
  assert.notEqual(computeRecipientId("cmp_001", "usr_001"), computeRecipientId("cmp_001", "usr_002"));
});

test("the company/user separator cannot be forged by concatenation", () => {
  // Without a separator these two would hash the same bytes. The id is scoped
  // by company, so a collision here would be a cross-tenant one.
  assert.notEqual(computeRecipientId("cmp", "001usr"), computeRecipientId("cmp001", "usr"));
});

import assert from "node:assert/strict";
import test from "node:test";

import {
  ACTIVITY_ACTIONS,
  ACTIVITY_RESOURCES,
  ACTIVITY_STATUSES,
  SYSTEM_ACTOR_USER_ID,
  isActivityAction,
  isActivityResource,
  isActivityStatus
} from "../src/modules/activity-logs/domain/entities/activity-log.entity.js";

/**
 * Milestone 20 decision D2: action/resource/status are controlled vocabularies,
 * not free text. These tests pin the vocabularies so widening one becomes a
 * deliberate edit rather than a side effect — the values are persisted in
 * Firestore and are part of the frozen public query contract
 * (`?action=`/`?resource=`), so a silent change would break stored history and
 * existing clients at the same time.
 */

test("the action vocabulary is exactly the verbs the frozen triggers produce", () => {
  assert.deepEqual([...ACTIVITY_ACTIONS], ["CREATE", "UPDATE", "ACTIVATE", "DEACTIVATE", "GENERATE"]);
});

test("the resource vocabulary is exactly the nouns the frozen triggers act on", () => {
  assert.deepEqual([...ACTIVITY_RESOURCES], ["INTEGRATION", "TOOL", "REPORT_SETTINGS", "REPORT"]);
});

test("the status vocabulary is SUCCESS/FAILURE", () => {
  assert.deepEqual([...ACTIVITY_STATUSES], ["SUCCESS", "FAILURE"]);
});

test("the Excalidraw's own query examples are valid values", () => {
  // "By Action: GET /api/activity-logs?action=UPDATE"
  // "By Resource: GET /api/activity-logs?resource=INTEGRATION"
  // "...?resource=REPORT_SETTINGS&action=UPDATE"
  assert.ok(isActivityAction("UPDATE"));
  assert.ok(isActivityResource("INTEGRATION"));
  assert.ok(isActivityResource("REPORT_SETTINGS"));
});

test("guards reject values outside the vocabulary, including case variants", () => {
  assert.equal(isActivityAction("DELETE"), false);
  assert.equal(isActivityAction("update"), false);
  assert.equal(isActivityAction(""), false);
  assert.equal(isActivityResource("CONVERSATION"), false);
  assert.equal(isActivityResource("integration"), false);
  assert.equal(isActivityStatus("SKIPPED"), false);
  assert.equal(isActivityStatus("PENDING"), false);
});

test("the system actor is a reserved constant, not an empty or absent userId", () => {
  // The frozen collection requires a userId, but report generation is driven by
  // the Milestone 16 scheduler with no user present. Attribution must still be
  // explicit and greppable rather than blank.
  assert.equal(SYSTEM_ACTOR_USER_ID, "SYSTEM");
  assert.ok(SYSTEM_ACTOR_USER_ID.length > 0);
});

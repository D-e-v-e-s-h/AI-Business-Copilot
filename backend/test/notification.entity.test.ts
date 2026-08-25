import assert from "node:assert/strict";
import test from "node:test";

import { NOTIFICATION_TYPES, isNotificationType } from "../src/modules/notifications/domain/entities/notification.entity.js";
import {
  MAX_NOTIFICATION_MESSAGE_LENGTH,
  buildNotificationMessage
} from "../src/modules/notifications/domain/services/notification-message.service.js";

/* ------------------------------------------------------------ type vocabulary */

test("the notification type vocabulary is exactly SUCCESS and FAILURE (decision D4)", () => {
  // Both values are derived from the architecture: the Excalidraw's example
  // document uses "SUCCESS" and its trigger table asks for a "success/failure
  // notification". Widening this later is cheap; narrowing it after documents
  // exist is not, which is why it is asserted rather than left implicit.
  assert.deepEqual([...NOTIFICATION_TYPES], ["SUCCESS", "FAILURE"]);
});

test("isNotificationType accepts the frozen values and rejects everything else", () => {
  assert.equal(isNotificationType("SUCCESS"), true);
  assert.equal(isNotificationType("FAILURE"), true);
  assert.equal(isNotificationType("INFO"), false);
  assert.equal(isNotificationType("WARNING"), false);
  assert.equal(isNotificationType("success"), false);
  assert.equal(isNotificationType(""), false);
});

/* ---------------------------------------------------------- message bounding */

test("buildNotificationMessage keeps a short message unchanged", () => {
  assert.equal(buildNotificationMessage("AI tools are ready."), "AI tools are ready.");
});

test("buildNotificationMessage normalises whitespace so a name cannot break the message", () => {
  assert.equal(
    buildNotificationMessage('Integration "Inventory\n\tERP"   was created   successfully.'),
    'Integration "Inventory ERP" was created successfully.'
  );
});

test("buildNotificationMessage trims surrounding whitespace", () => {
  assert.equal(buildNotificationMessage("   Tools ready.   "), "Tools ready.");
});

test("buildNotificationMessage caps an over-long message on a word boundary", () => {
  // An applicationName is validated at up to 200 characters, so two of them plus
  // surrounding text can exceed the cap; the store must stay bounded regardless.
  const message = `Integration "${"word ".repeat(120)}" was created successfully.`;

  const built = buildNotificationMessage(message);

  assert.ok(built.length <= MAX_NOTIFICATION_MESSAGE_LENGTH, "message must not exceed the cap");
  assert.ok(built.endsWith("…"), "a truncated message is marked as truncated");
  assert.ok(!built.includes("  "), "whitespace is normalised before truncation");
  // Cut on a word boundary: the character before the ellipsis is not a space.
  assert.notEqual(built.at(-2), " ");
});

test("buildNotificationMessage falls back rather than storing an empty message", () => {
  assert.equal(buildNotificationMessage("   \n\t  "), "You have a new notification.");
  assert.equal(buildNotificationMessage(""), "You have a new notification.");
});

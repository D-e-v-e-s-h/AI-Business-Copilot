import assert from "node:assert/strict";
import test from "node:test";

import {
  findDeliveryDestinationErrors,
  findDeliveryDestinationFormatErrors,
  isE164PhoneNumber
} from "../src/modules/report-settings/domain/services/delivery-destination.service.js";

// --------------------------------------------------------------------------
// E.164
// --------------------------------------------------------------------------

test("accepts E.164 numbers from several countries", () => {
  for (const number of ["+919876543210", "+14155550123", "+442071838750", "+861012345678", "+6421000000"]) {
    assert.equal(isE164PhoneNumber(number), true, `${number} should be a valid E.164 number`);
  }
});

test("rejects everything that is not a bare E.164 number", () => {
  const rejected = [
    "919876543210", // no leading +
    "+0919876543210", // country codes never start with 0
    "+91 98765 43210", // spaces
    "+91-98765-43210", // separators
    "(415) 555-0123",
    "+1415555012345678", // longer than 15 digits
    "+123456", // shorter than 7 digits
    "+", // nothing at all
    "+919876543210,+14155550123", // a list, not "a single E.164 phone number"
    "whatsapp:+919876543210" // a provider-prefixed address
  ];

  for (const value of rejected) {
    assert.equal(isE164PhoneNumber(value), false, `${value} should not be a valid E.164 number`);
  }
});

// --------------------------------------------------------------------------
// The architecture's rule: required when deliveryChannel = WHATSAPP
// --------------------------------------------------------------------------

test("a WHATSAPP channel with a valid destination has no errors", () => {
  assert.deepEqual(findDeliveryDestinationErrors("WHATSAPP", "+919876543210"), {});
});

test("a WHATSAPP channel with no destination reports a required-field error", () => {
  const errors = findDeliveryDestinationErrors("WHATSAPP", undefined);

  assert.deepEqual(Object.keys(errors), ["deliveryDestination"]);
  assert.match(errors.deliveryDestination!, /required when deliveryChannel is "WHATSAPP"/);
});

test("an empty destination is treated as absent rather than as a malformed number", () => {
  assert.match(findDeliveryDestinationErrors("WHATSAPP", "")!.deliveryDestination!, /required/);
});

test("a WHATSAPP channel with a malformed destination reports a format error", () => {
  const errors = findDeliveryDestinationErrors("WHATSAPP", "9876543210");

  assert.deepEqual(Object.keys(errors), ["deliveryDestination"]);
  assert.match(errors.deliveryDestination!, /E\.164/);
});

test("the error field name matches the request field, so validateRequest's shape is preserved", () => {
  // The use cases merge these errors into the same `{ field: message }` object
  // the Zod middleware produces; a mismatched key would surface as an error
  // about a field the client never sent.
  assert.ok("deliveryDestination" in findDeliveryDestinationErrors("WHATSAPP", undefined));
});

// --------------------------------------------------------------------------
// findDeliveryDestinationFormatErrors — the half a PATCH body can be judged by
// --------------------------------------------------------------------------

test("an absent destination has no format error, because absence is the other rule's business", () => {
  assert.deepEqual(findDeliveryDestinationFormatErrors(undefined), {});
});

test("a well-formed destination has no format error", () => {
  assert.deepEqual(findDeliveryDestinationFormatErrors("+919876543210"), {});
});

test("a malformed destination reports a format error whatever the channel would be", () => {
  const errors = findDeliveryDestinationFormatErrors("0123");

  assert.deepEqual(Object.keys(errors), ["deliveryDestination"]);
  assert.match(errors.deliveryDestination!, /E\.164/);
});

test("the two rules agree on the message for a malformed value", () => {
  // The complete-document rule delegates to the format rule, so a client never
  // sees two different wordings for the same mistake.
  assert.deepEqual(findDeliveryDestinationErrors("WHATSAPP", "0123"), findDeliveryDestinationFormatErrors("0123"));
});

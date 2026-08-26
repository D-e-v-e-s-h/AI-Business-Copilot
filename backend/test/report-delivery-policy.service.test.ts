import assert from "node:assert/strict";
import test from "node:test";

import {
  MAX_REPORT_DELIVERY_RETRIES,
  NON_RETRYABLE_REPORT_DELIVERY_STATUS_CODES,
  REPORT_DELIVERY_RETRY_DELAYS_MS,
  RETRYABLE_REPORT_DELIVERY_STATUS_CODES
} from "../src/modules/reports/domain/constants/report-delivery.constants.js";
import {
  buildReportDocumentFileName,
  describeUndeliverableSettings,
  isRetryableReportDeliveryStatus,
  isStoppingReportDeliveryStatus,
  reportDeliveryRetryDelayMs,
  shouldRetryReportDelivery
} from "../src/modules/reports/domain/services/report-delivery-policy.service.js";

// --------------------------------------------------------------------------
// The frozen policy, pinned to the approved decision
// --------------------------------------------------------------------------

test("the retryable set is exactly 429/500/502/503/504", () => {
  assert.deepEqual([...RETRYABLE_REPORT_DELIVERY_STATUS_CODES], [429, 500, 502, 503, 504]);
});

test("the non-retryable set is exactly 400/401/403", () => {
  assert.deepEqual([...NON_RETRYABLE_REPORT_DELIVERY_STATUS_CODES], [400, 401, 403]);
});

test("the bound is one initial attempt plus two retries", () => {
  assert.equal(MAX_REPORT_DELIVERY_RETRIES, 2);
});

test("the backoff is approximately one second then two", () => {
  assert.deepEqual([...REPORT_DELIVERY_RETRY_DELAYS_MS], [1_000, 2_000]);
  assert.equal(reportDeliveryRetryDelayMs(1), 1_000);
  assert.equal(reportDeliveryRetryDelayMs(2), 2_000);
});

test("the backoff table cannot be indexed past its own end", () => {
  // Guards a future raise of MAX_REPORT_DELIVERY_RETRIES without a matching
  // delay: it would degrade to repeating the last delay, never to undefined.
  assert.equal(reportDeliveryRetryDelayMs(3), 2_000);
  assert.equal(reportDeliveryRetryDelayMs(99), 2_000);
  assert.equal(reportDeliveryRetryDelayMs(0), 1_000);
});

test("classifies each status the way the policy says", () => {
  for (const status of RETRYABLE_REPORT_DELIVERY_STATUS_CODES) {
    assert.equal(isRetryableReportDeliveryStatus(status), true);
    assert.equal(isStoppingReportDeliveryStatus(status), false);
  }

  for (const status of NON_RETRYABLE_REPORT_DELIVERY_STATUS_CODES) {
    assert.equal(isStoppingReportDeliveryStatus(status), true);
    assert.equal(isRetryableReportDeliveryStatus(status), false);
  }
});

// --------------------------------------------------------------------------
// shouldRetryReportDelivery
// --------------------------------------------------------------------------

test("retries a retryable status until the bound and never past it", () => {
  assert.equal(shouldRetryReportDelivery(503, 1), true);
  assert.equal(shouldRetryReportDelivery(503, 2), true);
  assert.equal(shouldRetryReportDelivery(503, 3), false);
  assert.equal(shouldRetryReportDelivery(503, 4), false);
});

test("never retries a caller or authorization fault, even on the first attempt", () => {
  for (const status of [400, 401, 403]) {
    assert.equal(shouldRetryReportDelivery(status, 1), false);
  }
});

test("does not retry an unrecognised status", () => {
  // Neither list mentions 404 or 418; an unrecognised refusal is treated as
  // permanent rather than hammered.
  for (const status of [404, 409, 418, 451]) {
    assert.equal(shouldRetryReportDelivery(status, 1), false);
  }
});

test("retries a transport failure and charges it to the same budget", () => {
  assert.equal(shouldRetryReportDelivery(null, 1), true);
  assert.equal(shouldRetryReportDelivery(null, 2), true);
  assert.equal(shouldRetryReportDelivery(null, 3), false);
});

// --------------------------------------------------------------------------
// describeUndeliverableSettings
// --------------------------------------------------------------------------

test("settings with a valid WhatsApp destination are deliverable", () => {
  assert.equal(describeUndeliverableSettings({ deliveryChannel: "WHATSAPP", deliveryDestination: "+919876543210" }), null);
});

test("a settings document written before the field existed is undeliverable, not sent nowhere", () => {
  const reason = describeUndeliverableSettings({ deliveryChannel: "WHATSAPP", deliveryDestination: undefined });

  assert.ok(reason);
  assert.match(reason, /deliveryDestination is required/);
});

test("a malformed stored destination is undeliverable", () => {
  const reason = describeUndeliverableSettings({ deliveryChannel: "WHATSAPP", deliveryDestination: "not-a-number" });

  assert.ok(reason);
  assert.match(reason, /E\.164/);
});

// --------------------------------------------------------------------------
// The recipient-visible file name
// --------------------------------------------------------------------------

test("builds a readable file name from the application name and report date", () => {
  assert.equal(buildReportDocumentFileName("Inventory ERP", "2026-08-26"), "Inventory-ERP-2026-08-26.pdf");
});

test("reduces a hostile application name to a safe file name", () => {
  assert.equal(buildReportDocumentFileName("../../etc/passwd", "2026-08-26"), "etc-passwd-2026-08-26.pdf");
  assert.equal(buildReportDocumentFileName('Acme "Store" <x>', "2026-08-26"), "Acme-Store-x-2026-08-26.pdf");
});

test("falls back to a generic name when nothing usable survives sanitisation", () => {
  assert.equal(buildReportDocumentFileName("***", "2026-08-26"), "report-2026-08-26.pdf");
  assert.equal(buildReportDocumentFileName("", "2026-08-26"), "report-2026-08-26.pdf");
});

test("bounds the file name so a long application name cannot produce an unusable one", () => {
  const name = buildReportDocumentFileName("A".repeat(500), "2026-08-26");

  assert.equal(name, `${"A".repeat(60)}-2026-08-26.pdf`);
});

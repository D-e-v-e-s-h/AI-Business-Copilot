import assert from "node:assert/strict";
import test from "node:test";

import {
  findOriginError,
  isOriginAllowed,
  MAX_ORIGIN_LENGTH,
  normaliseAllowedOrigins
} from "../src/modules/integrations/domain/services/browser-origin.service.js";

/* ------------------------------------------------- Milestone 42: origin policy */

test("a serialized origin is accepted, with and without a port", () => {
  for (const origin of [
    "https://app.customer.com",
    "http://localhost:3000",
    "http://127.0.0.1:5173",
    "https://app.customer.com:8443"
  ]) {
    assert.equal(findOriginError(origin), null, origin);
  }
});

test("a trailing slash is rejected rather than silently trimmed", () => {
  // A browser sends "https://app.customer.com". Storing the slashed form would
  // register an origin that can never match, and the customer would have no way
  // to see why their widget was blocked.
  const error = findOriginError("https://app.customer.com/");

  assert.ok(error);
  assert.match(error, /Use the exact origin "https:\/\/app\.customer\.com"/);
});

test("a path, query or fragment is rejected", () => {
  for (const value of [
    "https://app.customer.com/widget",
    "https://app.customer.com?x=1",
    "https://app.customer.com#frag"
  ]) {
    assert.ok(findOriginError(value), value);
  }
});

test("mixed case is rejected with the exact origin named", () => {
  const error = findOriginError("https://App.Customer.COM");

  assert.ok(error);
  assert.match(error, /https:\/\/app\.customer\.com/);
});

test("credentials embedded in the origin are rejected", () => {
  assert.ok(findOriginError("https://user:pass@app.customer.com"));
});

test("only http and https are permitted", () => {
  for (const value of ["ftp://app.customer.com", "file://app.customer.com", "ws://app.customer.com"]) {
    assert.ok(findOriginError(value), value);
  }
});

test('the opaque origin "null" cannot be allow-listed', () => {
  // Sandboxed iframes, file:// pages and some redirected requests all send
  // "null". Allow-listing it would hand every one of them the same access.
  const error = findOriginError("null");

  assert.ok(error);
  assert.match(error, /opaque origin/);
});

test("an over-long value is rejected before it is parsed", () => {
  const tooLong = `https://${"a".repeat(MAX_ORIGIN_LENGTH)}.test`;

  assert.ok(findOriginError(tooLong));
});

test("garbage is rejected rather than throwing", () => {
  for (const value of ["", "   ", "not a url", "https://"]) {
    assert.ok(findOriginError(value), JSON.stringify(value));
  }
});

/* ------------------------------------------------------------- normalisation */

test("normalisation trims, drops blanks and de-duplicates while preserving order", () => {
  assert.deepEqual(
    normaliseAllowedOrigins(["  https://b.test ", "https://a.test", "", "https://b.test", "   "]),
    ["https://b.test", "https://a.test"]
  );
});

test("normalisation does not repair an invalid value, so validation can still report it", () => {
  // Silently fixing a trailing slash here would mean the customer never learns
  // their stored origin differs from what they typed.
  assert.deepEqual(normaliseAllowedOrigins(["https://a.test/"]), ["https://a.test/"]);
});

/* ------------------------------------------------------------------ matching */

test("matching is exact, never a prefix or subdomain rule", () => {
  const allowed = ["https://app.customer.com"];

  assert.equal(isOriginAllowed("https://app.customer.com", allowed), true);

  // The attack a prefix check would permit: an attacker-controlled host that
  // starts with the allowed origin's text.
  assert.equal(isOriginAllowed("https://app.customer.com.attacker.example", allowed), false);
  assert.equal(isOriginAllowed("https://evil.app.customer.com", allowed), false);

  // Scheme and port are part of the origin.
  assert.equal(isOriginAllowed("http://app.customer.com", allowed), false);
  assert.equal(isOriginAllowed("https://app.customer.com:8443", allowed), false);
});

test("an empty list permits nothing, which is the architecture's closed default", () => {
  assert.equal(isOriginAllowed("https://app.customer.com", []), false);
});

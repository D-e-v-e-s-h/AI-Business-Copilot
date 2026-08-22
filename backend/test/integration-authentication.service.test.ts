import assert from "node:assert/strict";
import test from "node:test";

import {
  buildAuthenticationHeaders,
  isExecutableAuthenticationType
} from "../src/modules/integrations/domain/services/integration-authentication.service.js";

test("builds a Bearer Authorization header for BEARER credentials", () => {
  assert.deepEqual(buildAuthenticationHeaders("BEARER", { bearerToken: "secret-token" }), {
    Authorization: "Bearer secret-token"
  });
});

test("builds the configured header for API_KEY credentials", () => {
  assert.deepEqual(buildAuthenticationHeaders("API_KEY", { apiKey: "key-123", headerName: "x-custom-key" }), {
    "x-custom-key": "key-123"
  });
});

test("builds no headers for NONE, for missing credentials, or for mismatched credential shapes", () => {
  assert.deepEqual(buildAuthenticationHeaders("NONE", null), {});
  assert.deepEqual(buildAuthenticationHeaders("BEARER", null), {});
  assert.deepEqual(buildAuthenticationHeaders("BEARER", { apiKey: "key-123", headerName: "x-key" }), {});
});

test("builds no headers for OAUTH2 — no token exchange exists to obtain an access token", () => {
  assert.deepEqual(
    buildAuthenticationHeaders("OAUTH2", {
      clientId: "client",
      clientSecret: "secret",
      tokenUrl: "https://example.com/token"
    }),
    {}
  );
});

test("only NONE, BEARER, and API_KEY are executable authentication types", () => {
  assert.equal(isExecutableAuthenticationType("NONE"), true);
  assert.equal(isExecutableAuthenticationType("BEARER"), true);
  assert.equal(isExecutableAuthenticationType("API_KEY"), true);
  assert.equal(isExecutableAuthenticationType("OAUTH2"), false);
});

import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import test from "node:test";

import express from "express";
import { SignJWT } from "jose";

import { authenticateJwt } from "../src/shared/middleware/auth.middleware.js";
import { errorMiddleware } from "../src/shared/middleware/error.middleware.js";

const secret = new TextEncoder().encode("test-main-application-secret");
const validClaims = { userId: "user-123", companyId: "company-456", role: "admin" };

const createToken = async (claims: Record<string, unknown> = validClaims, expiration?: number): Promise<string> => {
  const builder = new SignJWT(claims).setProtectedHeader({ alg: "HS256", typ: "JWT" }).setIssuedAt();

  if (expiration !== undefined) {
    builder.setExpirationTime(expiration);
  } else {
    builder.setExpirationTime("1h");
  }

  return builder.sign(secret);
};

const sendRequest = async (authorization?: string): Promise<{ status: number; data: unknown }> => {
  const app = express();

  app.get("/protected", authenticateJwt({ verificationKey: secret }), (request, response) => {
    response.status(200).json({ success: true, user: request.user });
  });
  app.use(errorMiddleware);

  const server = createServer(app);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  const address = server.address();
  assert(address && typeof address !== "string");

  try {
    const headers = authorization === undefined ? undefined : { Authorization: authorization };
    const response = await fetch(`http://127.0.0.1:${address.port}/protected`, { headers });

    return { status: response.status, data: await response.json() };
  } finally {
    server.close();
    await once(server, "close");
  }
};

const assertUnauthorized = (response: { status: number; data: unknown }): void => {
  assert.equal(response.status, 401);
  assert.deepEqual(response.data, {
    success: false,
    message: "Unauthorized",
    error: { code: "UNAUTHORIZED" }
  });
};

test("valid JWT continues and req.user contains only validated identity data", async () => {
  const token = await createToken({ ...validClaims, email: "user@example.com", extraClaim: "ignored" });
  const response = await sendRequest(`Bearer ${token}`);

  assert.equal(response.status, 200);
  assert.deepEqual(response.data, {
    success: true,
    user: { ...validClaims, email: "user@example.com" }
  });
});

test("missing Authorization header returns 401", async () => {
  assertUnauthorized(await sendRequest());
});

test("malformed Bearer header returns 401", async () => {
  assertUnauthorized(await sendRequest("Basic token"));
  assertUnauthorized(await sendRequest("Bearer"));
});

test("invalid JWT returns 401", async () => {
  assertUnauthorized(await sendRequest("Bearer not-a-jwt"));
});

test("expired JWT returns 401", async () => {
  const token = await createToken(validClaims, Math.floor(Date.now() / 1000) - 1);
  assertUnauthorized(await sendRequest(`Bearer ${token}`));
});

test("missing required identity claims returns 401", async () => {
  const { userId: _userId, ...missingUserId } = validClaims;
  const token = await createToken(missingUserId);
  assertUnauthorized(await sendRequest(`Bearer ${token}`));

  const { role: _role, ...missingRole } = validClaims;
  const missingRoleToken = await createToken(missingRole);
  assertUnauthorized(await sendRequest(`Bearer ${missingRoleToken}`));
});

test("valid JWT without optional email is accepted", async () => {
  const token = await createToken(validClaims);
  const response = await sendRequest(`Bearer ${token}`);

  assert.equal(response.status, 200);
  assert.deepEqual(response.data, { success: true, user: validClaims });
});

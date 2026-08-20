import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import test from "node:test";

import express from "express";
import { z } from "zod";

import { errorMiddleware } from "../src/shared/middleware/error.middleware.js";
import {
  validateRequest,
  type RequestValidationSchema
} from "../src/shared/middleware/validation.middleware.js";

const sendRequest = async (
  schemas: RequestValidationSchema,
  path: string,
  body?: unknown
): Promise<{ status: number; data: unknown }> => {
  const app = express();

  app.use(express.json());
  app.post("/widgets/:widgetId", validateRequest(schemas), (request, response) => {
    response.status(200).json({ success: true, validated: request.validated });
  });
  app.use(errorMiddleware);

  const server = createServer(app);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  const address = server.address();
  assert(address && typeof address !== "string");

  try {
    const response = await fetch(`http://127.0.0.1:${address.port}${path}`, {
      method: "POST",
      headers: body === undefined ? undefined : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body)
    });

    return { status: response.status, data: await response.json() };
  } finally {
    server.close();
    await once(server, "close");
  }
};

const schemas: RequestValidationSchema = {
  body: z.object({ name: z.string().min(1, "Name is required") }),
  query: z.object({ page: z.coerce.number().int().min(1, "Page must be at least 1") }),
  params: z.object({ widgetId: z.string().uuid("Widget ID must be a UUID") })
};

test("passes validated body, query, and route parameters to the next handler", async () => {
  const response = await sendRequest(
    schemas,
    "/widgets/123e4567-e89b-12d3-a456-426614174000?page=2",
    { name: "Widget" }
  );

  assert.equal(response.status, 200);
  assert.deepEqual(response.data, {
    success: true,
    validated: {
      body: { name: "Widget" },
      query: { page: 2 },
      params: { widgetId: "123e4567-e89b-12d3-a456-426614174000" }
    }
  });
});

test("rejects an invalid request body through the centralized error handler", async () => {
  const response = await sendRequest(schemas, "/widgets/123e4567-e89b-12d3-a456-426614174000?page=1", { name: "" });

  assert.equal(response.status, 400);
  assert.deepEqual(response.data, {
    success: false,
    message: "Validation failed",
    error: {
      code: "VALIDATION_ERROR",
      fields: { "body.name": "Name is required" }
    }
  });
});

test("rejects invalid query parameters", async () => {
  const response = await sendRequest(schemas, "/widgets/123e4567-e89b-12d3-a456-426614174000?page=0", { name: "Widget" });

  assert.equal(response.status, 400);
  assert.deepEqual(response.data, {
    success: false,
    message: "Validation failed",
    error: {
      code: "VALIDATION_ERROR",
      fields: { "query.page": "Page must be at least 1" }
    }
  });
});

test("rejects invalid route parameters", async () => {
  const response = await sendRequest(schemas, "/widgets/not-a-uuid?page=1", { name: "Widget" });

  assert.equal(response.status, 400);
  assert.deepEqual(response.data, {
    success: false,
    message: "Validation failed",
    error: {
      code: "VALIDATION_ERROR",
      fields: { "params.widgetId": "Widget ID must be a UUID" }
    }
  });
});

test("rejects unknown fields", async () => {
  const response = await sendRequest(
    schemas,
    "/widgets/123e4567-e89b-12d3-a456-426614174000?page=1",
    { name: "Widget", unexpected: true }
  );

  assert.equal(response.status, 400);
  assert.deepEqual(response.data, {
    success: false,
    message: "Validation failed",
    error: {
      code: "VALIDATION_ERROR",
      fields: { "body": "Unrecognized key(s) in object: 'unexpected'" }
    }
  });
});

import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import test from "node:test";

import express from "express";
import { SignJWT } from "jose";

import type { PermissionChecker } from "../src/modules/ai-permissions/usecase/check-permission.usecase.js";
import {
  createReportSettingsController,
  getReportSettingsController,
  updateReportSettingsController
} from "../src/modules/report-settings/controller/report-settings.controller.js";
import { applicationIdParamsSchema } from "../src/modules/report-settings/dto/application-id.params.js";
import { createReportSettingsRequestSchema } from "../src/modules/report-settings/dto/create-report-settings.request.js";
import { reportSettingIdParamsSchema } from "../src/modules/report-settings/dto/report-setting-id.params.js";
import { updateReportSettingsRequestSchema } from "../src/modules/report-settings/dto/update-report-settings.request.js";
import type { ReportSettings } from "../src/modules/report-settings/domain/entities/report-settings.entity.js";
import { AppError } from "../src/shared/errors/app-error.js";
import { authenticateJwt } from "../src/shared/middleware/auth.middleware.js";
import { requirePermission } from "../src/shared/middleware/authorize.middleware.js";
import { errorMiddleware } from "../src/shared/middleware/error.middleware.js";
import { validateRequest } from "../src/shared/middleware/validation.middleware.js";

const secret = new TextEncoder().encode("test-main-application-secret");

const createToken = async (claims: Record<string, unknown>): Promise<string> =>
  new SignJWT(claims).setProtectedHeader({ alg: "HS256", typ: "JWT" }).setIssuedAt().setExpirationTime("1h").sign(secret);

const alwaysAllow: PermissionChecker = { execute: async () => true };
const alwaysDeny: PermissionChecker = { execute: async () => false };

const sample: ReportSettings = {
  reportSettingId: "rs-1",
  companyId: "company-1",
  applicationId: "app-1",
  isEnabled: true,
  reportTime: "08:00",
  timezone: "Asia/Kolkata",
  reportFrequency: "DAILY",
  deliveryChannel: "WHATSAPP",
  deliveryDestination: "+919876543210",
  selectedSections: ["salesTrend"],
  sectionToolMapping: { salesTrend: "tool-1" },
  sectionFieldMapping: { salesTrend: { labelField: "month", valueField: "total_sales" } },
  createdAt: "2026-08-01T00:00:00.000Z",
  updatedAt: "2026-08-01T00:00:00.000Z"
};

const validBody = {
  applicationId: "app-1",
  isEnabled: true,
  reportTime: "08:00",
  timezone: "Asia/Kolkata",
  reportFrequency: "DAILY",
  deliveryChannel: "WHATSAPP",
  deliveryDestination: "+919876543210",
  selectedSections: ["salesTrend"],
  sectionToolMapping: { salesTrend: "tool-1" },
  sectionFieldMapping: { salesTrend: { labelField: "month", valueField: "total_sales" } }
};

const sendRequest = async (
  app: express.Express,
  path: string,
  options: { token?: string; method?: string; body?: unknown } = {}
): Promise<{ status: number; data: any }> => {
  app.use(errorMiddleware);

  const server = createServer(app);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  const address = server.address();
  assert(address && typeof address !== "string");

  try {
    const response = await fetch(`http://127.0.0.1:${address.port}${path}`, {
      method: options.method ?? "GET",
      headers: {
        ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
        ...(options.body === undefined ? {} : { "Content-Type": "application/json" })
      },
      body: options.body === undefined ? undefined : JSON.stringify(options.body)
    });

    return { status: response.status, data: await response.json() };
  } finally {
    server.close();
    await once(server, "close");
  }
};

test("POST /report-settings - creates settings using the companyId from the token, never the body", async () => {
  const app = express();
  app.use(express.json());

  let captured: any;
  app.post(
    "/report-settings",
    authenticateJwt({ verificationKey: secret }),
    requirePermission("report-settings:update", { checkPermission: alwaysAllow }),
    validateRequest({ body: createReportSettingsRequestSchema }),
    createReportSettingsController({
      execute: async (input) => {
        captured = input;
        return sample;
      }
    })
  );

  const token = await createToken({ userId: "user-1", companyId: "company-1", role: "Admin" });
  const { status, data } = await sendRequest(app, "/report-settings", {
    token,
    method: "POST",
    body: validBody
  });

  assert.equal(status, 201);
  assert.equal(data.success, true);
  assert.equal(captured.companyId, "company-1");
  assert.deepEqual(captured.sectionFieldMapping, validBody.sectionFieldMapping);
  assert.equal(data.data.reportSettingId, "rs-1");
});

test("POST /report-settings - a client-supplied companyId is rejected as an unknown field", async () => {
  const app = express();
  app.use(express.json());

  app.post(
    "/report-settings",
    authenticateJwt({ verificationKey: secret }),
    requirePermission("report-settings:update", { checkPermission: alwaysAllow }),
    validateRequest({ body: createReportSettingsRequestSchema }),
    createReportSettingsController({ execute: async () => sample })
  );

  const token = await createToken({ userId: "user-1", companyId: "company-1", role: "Admin" });
  const { status, data } = await sendRequest(app, "/report-settings", {
    token,
    method: "POST",
    body: { ...validBody, companyId: "company-2" }
  });

  assert.equal(status, 400);
  assert.equal(data.error.code, "VALIDATION_ERROR");
});

test("POST /report-settings - authentication runs before authorization", async () => {
  const app = express();
  app.use(express.json());

  app.post(
    "/report-settings",
    authenticateJwt({ verificationKey: secret }),
    requirePermission("report-settings:update", { checkPermission: alwaysDeny }),
    validateRequest({ body: createReportSettingsRequestSchema }),
    createReportSettingsController({ execute: async () => sample })
  );

  const { status, data } = await sendRequest(app, "/report-settings", { method: "POST", body: validBody });

  assert.equal(status, 401);
  assert.equal(data.error.code, "UNAUTHORIZED");
});

test("POST /report-settings - a role without report-settings:update gets 403", async () => {
  const app = express();
  app.use(express.json());

  app.post(
    "/report-settings",
    authenticateJwt({ verificationKey: secret }),
    requirePermission("report-settings:update", { checkPermission: alwaysDeny }),
    validateRequest({ body: createReportSettingsRequestSchema }),
    createReportSettingsController({ execute: async () => sample })
  );

  const token = await createToken({ userId: "user-1", companyId: "company-1", role: "Employee" });
  const { status, data } = await sendRequest(app, "/report-settings", { token, method: "POST", body: validBody });

  assert.equal(status, 403);
  assert.equal(data.error.code, "FORBIDDEN");
});

test("POST /report-settings - propagates 409 CONFLICT from the use case", async () => {
  const app = express();
  app.use(express.json());

  app.post(
    "/report-settings",
    authenticateJwt({ verificationKey: secret }),
    requirePermission("report-settings:update", { checkPermission: alwaysAllow }),
    validateRequest({ body: createReportSettingsRequestSchema }),
    createReportSettingsController({
      execute: async () => {
        throw new AppError("Report settings already exist for this application.", 409);
      }
    })
  );

  const token = await createToken({ userId: "user-1", companyId: "company-1", role: "Admin" });
  const { status, data } = await sendRequest(app, "/report-settings", { token, method: "POST", body: validBody });

  assert.equal(status, 409);
  assert.equal(data.error.code, "CONFLICT");
});

test("GET /report-settings/:applicationId - returns the mappings the future frontend needs", async () => {
  const app = express();

  let captured: string[] = [];
  app.get(
    "/report-settings/:applicationId",
    authenticateJwt({ verificationKey: secret }),
    requirePermission("report-settings:view", { checkPermission: alwaysAllow }),
    validateRequest({ params: applicationIdParamsSchema }),
    getReportSettingsController({
      execute: async (companyId: string, applicationId: string) => {
        captured = [companyId, applicationId];
        return sample;
      }
    })
  );

  const token = await createToken({ userId: "user-1", companyId: "company-1", role: "Admin" });
  const { status, data } = await sendRequest(app, "/report-settings/app-1", { token });

  assert.equal(status, 200);
  assert.deepEqual(captured, ["company-1", "app-1"]);
  assert.deepEqual(data.data.sectionFieldMapping, sample.sectionFieldMapping);
  assert.deepEqual(data.data.sectionToolMapping, sample.sectionToolMapping);
});

test("GET /report-settings/:applicationId - propagates 404 for an application with no settings", async () => {
  const app = express();

  app.get(
    "/report-settings/:applicationId",
    authenticateJwt({ verificationKey: secret }),
    requirePermission("report-settings:view", { checkPermission: alwaysAllow }),
    validateRequest({ params: applicationIdParamsSchema }),
    getReportSettingsController({
      execute: async () => {
        throw new AppError("Report settings not found for this application.", 404);
      }
    })
  );

  const token = await createToken({ userId: "user-1", companyId: "company-1", role: "Admin" });
  const { status, data } = await sendRequest(app, "/report-settings/app-9", { token });

  assert.equal(status, 404);
  assert.equal(data.error.code, "NOT_FOUND");
});

test("PATCH /report-settings/:reportSettingId - passes the merged update with the token's company", async () => {
  const app = express();
  app.use(express.json());

  let captured: any;
  app.patch(
    "/report-settings/:reportSettingId",
    authenticateJwt({ verificationKey: secret }),
    requirePermission("report-settings:update", { checkPermission: alwaysAllow }),
    validateRequest({ params: reportSettingIdParamsSchema, body: updateReportSettingsRequestSchema }),
    updateReportSettingsController({
      execute: async (input) => {
        captured = input;
        return { ...sample, isEnabled: false };
      }
    })
  );

  const token = await createToken({ userId: "user-1", companyId: "company-1", role: "Admin" });
  const { status, data } = await sendRequest(app, "/report-settings/rs-1", {
    token,
    method: "PATCH",
    body: { isEnabled: false, sectionFieldMapping: { salesTrend: { labelField: "m", valueField: "v" } } }
  });

  assert.equal(status, 200);
  assert.equal(captured.companyId, "company-1");
  assert.equal(captured.reportSettingId, "rs-1");
  assert.equal(captured.isEnabled, false);
  assert.equal(data.data.isEnabled, false);
});

test("PATCH /report-settings/:reportSettingId - rejects an empty body", async () => {
  const app = express();
  app.use(express.json());

  app.patch(
    "/report-settings/:reportSettingId",
    authenticateJwt({ verificationKey: secret }),
    requirePermission("report-settings:update", { checkPermission: alwaysAllow }),
    validateRequest({ params: reportSettingIdParamsSchema, body: updateReportSettingsRequestSchema }),
    updateReportSettingsController({ execute: async () => sample })
  );

  const token = await createToken({ userId: "user-1", companyId: "company-1", role: "Admin" });
  const { status, data } = await sendRequest(app, "/report-settings/rs-1", { token, method: "PATCH", body: {} });

  assert.equal(status, 400);
  assert.equal(data.error.code, "VALIDATION_ERROR");
});

// --------------------------------------------------------------------------
// Milestone 26 — deliveryDestination over the real route chain
// --------------------------------------------------------------------------

test("POST /report-settings - carries the delivery destination through to the use case and back", async () => {
  const app = express();
  app.use(express.json());

  let captured: any;
  app.post(
    "/report-settings",
    authenticateJwt({ verificationKey: secret }),
    requirePermission("report-settings:update", { checkPermission: alwaysAllow }),
    validateRequest({ body: createReportSettingsRequestSchema }),
    createReportSettingsController({
      execute: async (input) => {
        captured = input;
        return sample;
      }
    })
  );

  const token = await createToken({ userId: "user-1", companyId: "company-1", role: "Admin" });
  const { status, data } = await sendRequest(app, "/report-settings", { token, method: "POST", body: validBody });

  assert.equal(status, 201);
  assert.equal(captured.deliveryDestination, "+919876543210");
  // Read back by the owner, who has to be able to see and correct the number.
  assert.equal(data.data.deliveryDestination, "+919876543210");
});

test("POST /report-settings - a WHATSAPP body with no destination is rejected by validation", async () => {
  const app = express();
  app.use(express.json());

  let reached = false;
  app.post(
    "/report-settings",
    authenticateJwt({ verificationKey: secret }),
    requirePermission("report-settings:update", { checkPermission: alwaysAllow }),
    validateRequest({ body: createReportSettingsRequestSchema }),
    createReportSettingsController({
      execute: async () => {
        reached = true;
        return sample;
      }
    })
  );

  const { deliveryDestination, ...withoutDestination } = validBody;
  const token = await createToken({ userId: "user-1", companyId: "company-1", role: "Admin" });
  const { status, data } = await sendRequest(app, "/report-settings", {
    token,
    method: "POST",
    body: withoutDestination
  });

  assert.equal(status, 400);
  assert.equal(data.error.code, "VALIDATION_ERROR");
  assert.ok(data.error.fields["body.deliveryDestination"]);
  assert.equal(reached, false, "an undeliverable configuration must never reach the use case");
});

test("POST /report-settings - a malformed destination is rejected with a field-level error", async () => {
  const app = express();
  app.use(express.json());

  app.post(
    "/report-settings",
    authenticateJwt({ verificationKey: secret }),
    requirePermission("report-settings:update", { checkPermission: alwaysAllow }),
    validateRequest({ body: createReportSettingsRequestSchema }),
    createReportSettingsController({ execute: async () => sample })
  );

  const token = await createToken({ userId: "user-1", companyId: "company-1", role: "Admin" });
  const { status, data } = await sendRequest(app, "/report-settings", {
    token,
    method: "POST",
    body: { ...validBody, deliveryDestination: "9876543210" }
  });

  assert.equal(status, 400);
  assert.match(data.error.fields["body.deliveryDestination"], /E\.164/);
});

test("PATCH /report-settings/:id - updates the destination on its own", async () => {
  const app = express();
  app.use(express.json());

  let captured: any;
  app.patch(
    "/report-settings/:reportSettingId",
    authenticateJwt({ verificationKey: secret }),
    requirePermission("report-settings:update", { checkPermission: alwaysAllow }),
    validateRequest({ params: reportSettingIdParamsSchema, body: updateReportSettingsRequestSchema }),
    updateReportSettingsController({
      execute: async (input) => {
        captured = input;
        return { ...sample, deliveryDestination: "+14155550123" };
      }
    })
  );

  const token = await createToken({ userId: "user-1", companyId: "company-1", role: "Admin" });
  const { status, data } = await sendRequest(app, "/report-settings/rs-1", {
    token,
    method: "PATCH",
    body: { deliveryDestination: "+14155550123" }
  });

  assert.equal(status, 200);
  assert.equal(captured.deliveryDestination, "+14155550123");
  assert.equal(data.data.deliveryDestination, "+14155550123");
});

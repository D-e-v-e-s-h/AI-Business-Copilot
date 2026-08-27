import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import test from "node:test";

import express from "express";
import { SignJWT } from "jose";

import type { PermissionChecker } from "../src/modules/ai-permissions/usecase/check-permission.usecase.js";
import {
  downloadReportController,
  listReportsController
} from "../src/modules/reports/controller/report.controller.js";
import { listReportsQuerySchema } from "../src/modules/reports/dto/list-reports.query.js";
import { reportIdParamsSchema } from "../src/modules/reports/dto/report-id.params.js";
import {
  computeReportExpiry,
  type StoredReport
} from "../src/modules/reports/domain/entities/stored-report.entity.js";
import type { DownloadReportUseCase } from "../src/modules/reports/usecase/download-report.usecase.js";
import type { ListReportsUseCase } from "../src/modules/reports/usecase/list-reports.usecase.js";
import { authenticateJwt } from "../src/shared/middleware/auth.middleware.js";
import { requirePermission } from "../src/shared/middleware/authorize.middleware.js";
import { errorMiddleware } from "../src/shared/middleware/error.middleware.js";
import { validateRequest } from "../src/shared/middleware/validation.middleware.js";
import { AppError } from "../src/shared/errors/app-error.js";

const secret = new TextEncoder().encode("test-main-application-secret");

const createToken = async (claims: Record<string, unknown>): Promise<string> =>
  new SignJWT(claims).setProtectedHeader({ alg: "HS256", typ: "JWT" }).setIssuedAt().setExpirationTime("1h").sign(secret);

const alwaysAllow: PermissionChecker = { execute: async () => true };
const alwaysDeny: PermissionChecker = { execute: async () => false };

const pdf = Buffer.from("%PDF-1.7 binary report bytes");

const sample: StoredReport = {
  reportId: "report:rs-1:2026-08-27",
  companyId: "company-1",
  applicationId: "app-1",
  reportSettingId: "rs-1",
  reportDate: "2026-08-27",
  storagePath: "reports/company-1/rs-1/2026-08-27.pdf",
  fileName: "business-report-2026-08-27.pdf",
  contentType: "application/pdf",
  fileSize: pdf.byteLength,
  createdAt: "2026-08-27T05:00:00.000Z",
  expiresAt: computeReportExpiry("2026-08-27T05:00:00.000Z")
};

type RawResponse = {
  status: number;
  contentType: string;
  disposition: string;
  contentLength: string;
  body: Buffer;
};

const sendRequest = async (app: express.Express, path: string, options: { token?: string } = {}): Promise<RawResponse> => {
  app.use(errorMiddleware);

  const server = createServer(app);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  const address = server.address();
  assert(address && typeof address !== "string");

  try {
    const response = await fetch(`http://127.0.0.1:${address.port}${path}`, {
      headers: options.token ? { Authorization: `Bearer ${options.token}` } : {}
    });

    return {
      status: response.status,
      contentType: response.headers.get("content-type") ?? "",
      disposition: response.headers.get("content-disposition") ?? "",
      contentLength: response.headers.get("content-length") ?? "",
      body: Buffer.from(await response.arrayBuffer())
    };
  } finally {
    server.close();
    await once(server, "close");
  }
};

const listApp = (checker: PermissionChecker, useCase: Pick<ListReportsUseCase, "execute">): express.Express => {
  const app = express();

  app.get(
    "/api/reports",
    authenticateJwt({ verificationKey: secret }),
    requirePermission("report-settings:view", { checkPermission: checker }),
    validateRequest({ query: listReportsQuerySchema }),
    listReportsController(useCase)
  );

  return app;
};

const downloadApp = (checker: PermissionChecker, useCase: Pick<DownloadReportUseCase, "execute">): express.Express => {
  const app = express();

  app.get(
    "/api/reports/:reportId",
    authenticateJwt({ verificationKey: secret }),
    requirePermission("report-settings:view", { checkPermission: checker }),
    validateRequest({ params: reportIdParamsSchema }),
    downloadReportController(useCase)
  );

  return app;
};

const token = () => createToken({ userId: "usr-1", companyId: "company-1", role: "Admin", email: "a@b.com" });

const failingList: Pick<ListReportsUseCase, "execute"> = {
  execute: async () => assert.fail("the controller must not run")
};

const failingDownload: Pick<DownloadReportUseCase, "execute"> = {
  execute: async () => assert.fail("the controller must not run")
};

// --------------------------------------------------------------------------
// GET /api/reports
// --------------------------------------------------------------------------

test("lists reports in the standard envelope with pagination", async () => {
  const app = listApp(alwaysAllow, {
    execute: async () => ({ items: [sample], total: 1, page: 1, limit: 20, totalPages: 1 })
  });

  const response = await sendRequest(app, "/api/reports", { token: await token() });
  const body = JSON.parse(response.body.toString());

  assert.equal(response.status, 200);
  assert.match(response.contentType, /application\/json/);
  assert.equal(body.success, true);
  assert.equal(body.message, "Reports fetched successfully");
  assert.deepEqual(body.pagination, { page: 1, limit: 20, total: 1, totalPages: 1 });
  assert.equal(body.data[0].reportId, "report:rs-1:2026-08-27");
  assert.equal(body.data[0].expiresAt, "2026-11-25T05:00:00.000Z", "the Timestamp is published as ISO-8601");
});

test("the list response never exposes the internal storage path", async () => {
  const app = listApp(alwaysAllow, {
    execute: async () => ({ items: [sample], total: 1, page: 1, limit: 20, totalPages: 1 })
  });

  const response = await sendRequest(app, "/api/reports", { token: await token() });

  assert.doesNotMatch(response.body.toString(), /storagePath|reports\/company-1/);
});

test("companyId always comes from the token, never from the query string", async () => {
  const seen: string[] = [];
  const app = listApp(alwaysAllow, {
    execute: async (input) => {
      seen.push(input.companyId);

      return { items: [], total: 0, page: 1, limit: 20, totalPages: 0 };
    }
  });

  const response = await sendRequest(app, "/api/reports", { token: await token() });

  assert.equal(response.status, 200);
  assert.deepEqual(seen, ["company-1"]);
});

test("a client-supplied companyId is rejected outright, not silently ignored", async () => {
  // The query schema is `.strict()`, so tenant spoofing is a 400 naming the
  // field rather than a request that quietly does the right thing anyway.
  const app = listApp(alwaysAllow, failingList);

  const response = await sendRequest(app, "/api/reports?companyId=company-2", { token: await token() });
  const body = JSON.parse(response.body.toString());

  assert.equal(response.status, 400);
  assert.equal(body.success, false);
  assert.equal(body.error.code, "VALIDATION_ERROR");
  assert.ok(Object.keys(body.error.fields ?? {}).length > 0);
});

test("the frozen query parameters reach the use case", async () => {
  const seen: unknown[] = [];
  const app = listApp(alwaysAllow, {
    execute: async (input) => {
      seen.push(input);

      return { items: [], total: 0, page: 2, limit: 5, totalPages: 0 };
    }
  });

  await sendRequest(app, "/api/reports?page=2&limit=5&applicationId=app-2&from=2026-08-01&to=2026-08-27", {
    token: await token()
  });

  assert.deepEqual(seen, [
    { companyId: "company-1", applicationId: "app-2", from: "2026-08-01", to: "2026-08-27", page: 2, limit: 5 }
  ]);
});

test("listing requires report-settings:view", async () => {
  const app = listApp(alwaysDeny, failingList);

  const response = await sendRequest(app, "/api/reports", { token: await token() });
  const body = JSON.parse(response.body.toString());

  assert.equal(response.status, 403);
  assert.equal(body.error.code, "FORBIDDEN");
});

test("listing requires authentication", async () => {
  const app = listApp(alwaysAllow, failingList);

  const response = await sendRequest(app, "/api/reports");

  assert.equal(response.status, 401);
});

// --------------------------------------------------------------------------
// GET /api/reports/:reportId
// --------------------------------------------------------------------------

test("a successful download is raw binary PDF, exempt from the response envelope", async () => {
  const app = downloadApp(alwaysAllow, { execute: async () => ({ report: sample, pdf }) });

  const response = await sendRequest(app, "/api/reports/report:rs-1:2026-08-27", { token: await token() });

  assert.equal(response.status, 200);
  assert.equal(response.contentType, "application/pdf");
  assert.equal(response.contentLength, String(pdf.byteLength));
  assert.equal(response.disposition, 'attachment; filename="business-report-2026-08-27.pdf"');
  assert.deepEqual(response.body, pdf, "the bytes are the response, not a field inside one");
  assert.throws(() => JSON.parse(response.body.toString()), "a PDF body is deliberately not JSON");
});

test("the colon-bearing reportId survives routing and reaches the use case whole", async () => {
  const seen: Array<[string, string]> = [];
  const app = downloadApp(alwaysAllow, {
    execute: async (companyId, reportId) => {
      seen.push([companyId, reportId]);

      return { report: sample, pdf };
    }
  });

  await sendRequest(app, "/api/reports/report:rs-1:2026-08-27", { token: await token() });

  assert.deepEqual(seen, [["company-1", "report:rs-1:2026-08-27"]]);
});

test("a download error still uses the standard envelope", async () => {
  // "Error responses continue to use the standard response envelope." Only the
  // success path is exempt.
  const app = downloadApp(alwaysAllow, {
    execute: async () => {
      throw new AppError('Report "report:rs-9:2026-08-27" was not found.', 404);
    }
  });

  const response = await sendRequest(app, "/api/reports/report:rs-9:2026-08-27", { token: await token() });
  const body = JSON.parse(response.body.toString());

  assert.equal(response.status, 404);
  assert.match(response.contentType, /application\/json/);
  assert.deepEqual(body, {
    success: false,
    message: 'Report "report:rs-9:2026-08-27" was not found.',
    error: { code: "NOT_FOUND" }
  });
});

test("downloading requires report-settings:view", async () => {
  const app = downloadApp(alwaysDeny, failingDownload);

  const response = await sendRequest(app, "/api/reports/report:rs-1:2026-08-27", { token: await token() });
  const body = JSON.parse(response.body.toString());

  assert.equal(response.status, 403);
  assert.equal(body.error.code, "FORBIDDEN");
  assert.match(response.contentType, /application\/json/, "a denied download is JSON, never a PDF");
});

test("downloading requires authentication", async () => {
  const app = downloadApp(alwaysAllow, failingDownload);

  const response = await sendRequest(app, "/api/reports/report:rs-1:2026-08-27");

  assert.equal(response.status, 401);
  assert.match(response.contentType, /application\/json/);
});

test("the download uses the caller's own companyId for the ownership check", async () => {
  const seen: string[] = [];
  const app = downloadApp(alwaysAllow, {
    execute: async (companyId) => {
      seen.push(companyId);

      return { report: sample, pdf };
    }
  });

  const other = await createToken({ userId: "usr-9", companyId: "company-2", role: "Admin", email: "c@d.com" });
  await sendRequest(app, "/api/reports/report:rs-1:2026-08-27", { token: other });

  assert.deepEqual(seen, ["company-2"], "ownership is checked against the token, not the path");
});

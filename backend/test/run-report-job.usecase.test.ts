import assert from "node:assert/strict";
import test from "node:test";

import { createReportJobProcessor } from "../src/infrastructure/queue/report-queue.js";
import type { ReportSettings } from "../src/modules/report-settings/domain/entities/report-settings.entity.js";
import { parseReportJobPayload } from "../src/modules/reports/domain/entities/report-job.entity.js";
import type { ReportGeneratorPort } from "../src/modules/reports/domain/ports/report-generator.js";
import type { ReportSettingsLookupPort } from "../src/modules/reports/domain/ports/report-settings-lookup.js";
import { RunReportJobUseCase } from "../src/modules/reports/usecase/run-report-job.usecase.js";
import { AppError } from "../src/shared/errors/app-error.js";

const settings = (overrides: Partial<ReportSettings> = {}): ReportSettings => ({
  reportSettingId: "rs-1",
  companyId: "company-1",
  applicationId: "app-1",
  isEnabled: true,
  reportTime: "08:00",
  timezone: "UTC",
  reportFrequency: "DAILY",
  deliveryChannel: "WHATSAPP",
  deliveryDestination: "+919876543210",
  selectedSections: ["salesTrend"],
  sectionToolMapping: { salesTrend: "tool-1" },
  sectionFieldMapping: { salesTrend: { labelField: "month", valueField: "total_sales" } },
  createdAt: "2026-08-01T00:00:00.000Z",
  updatedAt: "2026-08-01T00:00:00.000Z",
  ...overrides
});

/** Mirrors GetReportSettingsUseCase: company-scoped, 404 for anything else. */
const createLookup = (stored: ReportSettings[]): ReportSettingsLookupPort => ({
  execute: async (companyId, applicationId) => {
    const found = stored.find((item) => item.companyId === companyId && item.applicationId === applicationId);

    if (!found) {
      throw new AppError("Report settings not found.", 404, "NOT_FOUND");
    }

    return found;
  }
});

const createGenerator = (status: "GENERATED" | "SKIPPED" = "GENERATED") => {
  const calls: Array<{ companyId: string; applicationId: string; date?: string }> = [];

  const generator: ReportGeneratorPort & { calls: typeof calls } = {
    calls,
    execute: async (input) => {
      calls.push(input);

      return { status };
    }
  };

  return generator;
};

const validPayload = {
  reportSettingId: "rs-1",
  companyId: "company-1",
  applicationId: "app-1",
  reportDate: "2026-08-23"
};

test("parseReportJobPayload accepts exactly the four identifiers", () => {
  assert.deepEqual(parseReportJobPayload(validPayload), validPayload);
});

test("parseReportJobPayload rejects malformed, incomplete or blank payloads", () => {
  const { reportDate: _omitted, ...missingDate } = validPayload;

  for (const value of [
    null,
    undefined,
    "rs-1",
    42,
    [],
    {},
    missingDate,
    { ...validPayload, companyId: "" },
    { ...validPayload, companyId: "   " },
    { ...validPayload, reportSettingId: 7 }
  ]) {
    assert.equal(parseReportJobPayload(value), null, `expected ${JSON.stringify(value)} to be rejected`);
  }
});

test("parseReportJobPayload rejects a payload carrying anything extra", () => {
  assert.equal(parseReportJobPayload({ ...validPayload, bearerToken: "secret" }), null);
  assert.equal(parseReportJobPayload({ ...validPayload, userId: "usr-1" }), null);
});

test("runs Milestone 15 report generation for the queued report date", async () => {
  const generator = createGenerator();
  const useCase = new RunReportJobUseCase(createLookup([settings()]), generator);

  const result = await useCase.execute(validPayload);

  assert.deepEqual(generator.calls, [{ companyId: "company-1", applicationId: "app-1", date: "2026-08-23" }]);
  assert.deepEqual(result, {
    status: "GENERATED",
    reportSettingId: "rs-1",
    companyId: "company-1",
    applicationId: "app-1",
    reportDate: "2026-08-23"
  });
});

test("reports a skipped generation rather than treating it as a failure", async () => {
  const useCase = new RunReportJobUseCase(createLookup([settings()]), createGenerator("SKIPPED"));

  assert.equal((await useCase.execute(validPayload)).status, "SKIPPED");
});

test("a retried job regenerates the same report date, so the analytics snapshot stays idempotent", async () => {
  const generator = createGenerator();
  const useCase = new RunReportJobUseCase(createLookup([settings()]), generator);

  await useCase.execute(validPayload);
  await useCase.execute(validPayload);

  assert.deepEqual(
    generator.calls.map((call) => call.date),
    ["2026-08-23", "2026-08-23"]
  );
});

test("rejects a malformed payload before any generation is attempted", async () => {
  const generator = createGenerator();
  const useCase = new RunReportJobUseCase(createLookup([settings()]), generator);

  await assert.rejects(
    () => useCase.execute({ companyId: "company-1" }),
    (error: AppError) => error.statusCode === 400 && error.code === "VALIDATION_ERROR"
  );
  assert.equal(generator.calls.length, 0);
});

test("refuses a job whose application belongs to another company", async () => {
  const generator = createGenerator();
  const useCase = new RunReportJobUseCase(createLookup([settings({ companyId: "company-2" })]), generator);

  await assert.rejects(
    () => useCase.execute(validPayload),
    (error: AppError) => error.statusCode === 404
  );
  assert.equal(generator.calls.length, 0);
});

test("refuses a job whose reportSettingId no longer matches the application's settings", async () => {
  const generator = createGenerator();
  const useCase = new RunReportJobUseCase(createLookup([settings({ reportSettingId: "rs-other" })]), generator);

  await assert.rejects(
    () => useCase.execute(validPayload),
    (error: AppError) => error.statusCode === 404 && error.code === "NOT_FOUND"
  );
  assert.equal(generator.calls.length, 0);
});

test("propagates a generation failure so the queue's bounded retry applies", async () => {
  const failing: ReportGeneratorPort = {
    execute: async () => {
      throw new Error("chart rendering exploded");
    }
  };
  const useCase = new RunReportJobUseCase(createLookup([settings()]), failing);

  await assert.rejects(() => useCase.execute(validPayload), /chart rendering exploded/);
});

test("the worker processor hands the job data straight to the use case", async () => {
  const generator = createGenerator();
  const processor = createReportJobProcessor(async () => new RunReportJobUseCase(createLookup([settings()]), generator));

  const result = await processor({ data: validPayload });

  assert.equal(result.status, "GENERATED");
  assert.deepEqual(generator.calls, [{ companyId: "company-1", applicationId: "app-1", date: "2026-08-23" }]);
});

test("the worker processor surfaces a failure so BullMQ can retry the job", async () => {
  const processor = createReportJobProcessor(
    async () =>
      new RunReportJobUseCase(createLookup([settings()]), {
        execute: async () => {
          throw new Error("temporary outage");
        }
      })
  );

  await assert.rejects(() => processor({ data: validPayload }), /temporary outage/);
});

test("the report-generation graph is built per job, not when the worker is created", async () => {
  let built = 0;
  const processor = createReportJobProcessor(async () => {
    built += 1;

    return new RunReportJobUseCase(createLookup([settings()]), createGenerator());
  });

  assert.equal(built, 0, "creating the processor must not construct the M15 graph");

  await processor({ data: validPayload });
  await processor({ data: validPayload });

  assert.equal(built, 2);
});

test("a failure while building the report-generation graph fails that job only", async () => {
  const processor = createReportJobProcessor(async () => {
    throw new Error("chart canvas unavailable");
  });

  await assert.rejects(() => processor({ data: validPayload }), /chart canvas unavailable/);
});

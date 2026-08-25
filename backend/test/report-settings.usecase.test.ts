import assert from "node:assert/strict";
import test from "node:test";

import type { AppError } from "../src/shared/errors/app-error.js";
import type { ReportSettings } from "../src/modules/report-settings/domain/entities/report-settings.entity.js";
import type { ReportSettingsRepository } from "../src/modules/report-settings/domain/repository/report-settings.repository.js";
import { findIncompleteSectionMappings } from "../src/modules/report-settings/domain/services/section-mapping.service.js";
import { CreateReportSettingsUseCase } from "../src/modules/report-settings/usecase/create-report-settings.usecase.js";
import { GetReportSettingsUseCase } from "../src/modules/report-settings/usecase/get-report-settings.usecase.js";
import { UpdateReportSettingsUseCase } from "../src/modules/report-settings/usecase/update-report-settings.usecase.js";

const existingSettings: ReportSettings = {
  reportSettingId: "rs-1",
  companyId: "company-1",
  applicationId: "app-1",
  isEnabled: true,
  reportTime: "08:00",
  timezone: "Asia/Kolkata",
  reportFrequency: "DAILY",
  deliveryChannel: "WHATSAPP",
  selectedSections: ["salesTrend"],
  sectionToolMapping: { salesTrend: "tool-1" },
  sectionFieldMapping: { salesTrend: { labelField: "month", valueField: "total_sales" } },
  createdAt: "2026-08-01T00:00:00.000Z",
  updatedAt: "2026-08-01T00:00:00.000Z"
};

const createRepository = (seed: ReportSettings[] = []) => {
  const stored = [...seed];

  const repository: ReportSettingsRepository & { stored: ReportSettings[] } = {
    stored,
    create: async (settings) => {
      stored.push(settings);
    },
    update: async (settings) => {
      const index = stored.findIndex((item) => item.reportSettingId === settings.reportSettingId);
      stored[index] = settings;
    },
    findById: async (companyId, reportSettingId) =>
      stored.find((item) => item.reportSettingId === reportSettingId && item.companyId === companyId) ?? null,
    findByApplication: async (companyId, applicationId) =>
      stored.find((item) => item.applicationId === applicationId && item.companyId === companyId) ?? null,
    listEnabledAcrossCompanies: async () => stored.filter((item) => item.isEnabled)
  };

  return repository;
};

const allowAnyApplication = { execute: async () => ({}) };

const validCreateInput = {
  companyId: "company-1",
  applicationId: "app-1",
  isEnabled: true,
  reportTime: "08:00",
  timezone: "Asia/Kolkata",
  reportFrequency: "DAILY" as const,
  deliveryChannel: "WHATSAPP" as const,
  selectedSections: ["salesTrend" as const],
  sectionToolMapping: { salesTrend: "tool-1" },
  sectionFieldMapping: { salesTrend: { labelField: "month", valueField: "total_sales" } }
};

test("findIncompleteSectionMappings - only enabled sections require a mapping", () => {
  const errors = findIncompleteSectionMappings(
    ["salesTrend"],
    { salesTrend: "tool-1", topProducts: "tool-3" },
    { salesTrend: { labelField: "month", valueField: "total" } }
  );

  assert.deepEqual(errors, {});
});

test("findIncompleteSectionMappings - reports a selected section missing its tool and field mapping", () => {
  const errors = findIncompleteSectionMappings(["salesTrend", "topProducts"], { salesTrend: "tool-1" }, {
    salesTrend: { labelField: "month", valueField: "total" }
  });

  assert.deepEqual(Object.keys(errors).sort(), [
    "sectionFieldMapping.topProducts",
    "sectionToolMapping.topProducts"
  ]);
});

test("create - persists report settings with a generated id and company from the caller", async () => {
  const repository = createRepository();
  const useCase = new CreateReportSettingsUseCase(repository, allowAnyApplication);

  const created = await useCase.execute(validCreateInput);

  assert.equal(created.companyId, "company-1");
  assert.equal(created.applicationId, "app-1");
  assert.equal(typeof created.reportSettingId, "string");
  assert.notEqual(created.reportSettingId, "");
  assert.deepEqual(created.sectionFieldMapping, validCreateInput.sectionFieldMapping);
  assert.equal(repository.stored.length, 1);
});

test("create - propagates the 404 raised when the application does not belong to the company", async () => {
  const useCase = new CreateReportSettingsUseCase(createRepository(), {
    execute: async () => {
      throw Object.assign(new Error("Integration not found."), { statusCode: 404 });
    }
  });

  await assert.rejects(() => useCase.execute(validCreateInput), /Integration not found/);
});

test("create - rejects a selected section without a tool mapping", async () => {
  const useCase = new CreateReportSettingsUseCase(createRepository(), allowAnyApplication);

  const error = (await useCase
    .execute({ ...validCreateInput, sectionToolMapping: {} })
    .then(() => null)
    .catch((caught: AppError) => caught)) as AppError;

  assert.equal(error.statusCode, 400);
  assert.equal(error.code, "VALIDATION_ERROR");
  assert.ok(error.fields?.["sectionToolMapping.salesTrend"]);
});

test("create - rejects a selected section without a field mapping", async () => {
  const useCase = new CreateReportSettingsUseCase(createRepository(), allowAnyApplication);

  const error = (await useCase
    .execute({ ...validCreateInput, sectionFieldMapping: {} })
    .then(() => null)
    .catch((caught: AppError) => caught)) as AppError;

  assert.equal(error.statusCode, 400);
  assert.ok(error.fields?.["sectionFieldMapping.salesTrend"]);
});

test("create - returns 409 CONFLICT because only one settings document exists per application", async () => {
  const useCase = new CreateReportSettingsUseCase(createRepository([existingSettings]), allowAnyApplication);

  const error = (await useCase
    .execute(validCreateInput)
    .then(() => null)
    .catch((caught: AppError) => caught)) as AppError;

  assert.equal(error.statusCode, 409);
  assert.equal(error.code, "CONFLICT");
});

test("create - allows another company to configure its own settings for a same-named application", async () => {
  const repository = createRepository([existingSettings]);
  const useCase = new CreateReportSettingsUseCase(repository, allowAnyApplication);

  const created = await useCase.execute({ ...validCreateInput, companyId: "company-2" });

  assert.equal(created.companyId, "company-2");
  assert.equal(repository.stored.length, 2);
});

test("get - returns the settings for the caller's own application", async () => {
  const useCase = new GetReportSettingsUseCase(createRepository([existingSettings]));

  const settings = await useCase.execute("company-1", "app-1");

  assert.equal(settings.reportSettingId, "rs-1");
});

test("get - another company's settings surface as 404, not 403", async () => {
  const useCase = new GetReportSettingsUseCase(createRepository([existingSettings]));

  const error = (await useCase
    .execute("company-2", "app-1")
    .then(() => null)
    .catch((caught: AppError) => caught)) as AppError;

  assert.equal(error.statusCode, 404);
  assert.equal(error.code, "NOT_FOUND");
});

test("update - merges a partial update and bumps updatedAt", async () => {
  const repository = createRepository([existingSettings]);
  const useCase = new UpdateReportSettingsUseCase(repository);

  const updated = await useCase.execute({
    companyId: "company-1",
    userId: "user-1",
    reportSettingId: "rs-1",
    isEnabled: false,
    reportTime: "18:30"
  });

  assert.equal(updated.isEnabled, false);
  assert.equal(updated.reportTime, "18:30");
  assert.equal(updated.timezone, "Asia/Kolkata");
  assert.notEqual(updated.updatedAt, existingSettings.updatedAt);
  assert.equal(repository.stored[0]?.reportTime, "18:30");
});

test("update - replaces the field mapping wholesale so a section's mapping can be removed", async () => {
  const useCase = new UpdateReportSettingsUseCase(createRepository([existingSettings]));

  const updated = await useCase.execute({
    companyId: "company-1",
    userId: "user-1",
    reportSettingId: "rs-1",
    selectedSections: [],
    sectionFieldMapping: {}
  });

  assert.deepEqual(updated.sectionFieldMapping, {});
  assert.deepEqual(updated.selectedSections, []);
});

test("update - validates the merged result, rejecting a newly selected but unmapped section", async () => {
  const useCase = new UpdateReportSettingsUseCase(createRepository([existingSettings]));

  const error = (await useCase
    .execute({ companyId: "company-1", userId: "user-1", reportSettingId: "rs-1", selectedSections: ["salesTrend", "topProducts"] })
    .then(() => null)
    .catch((caught: AppError) => caught)) as AppError;

  assert.equal(error.statusCode, 400);
  assert.ok(error.fields?.["sectionToolMapping.topProducts"]);
});

test("update - rejects removing a mapping that the stored selection still needs", async () => {
  const useCase = new UpdateReportSettingsUseCase(createRepository([existingSettings]));

  const error = (await useCase
    .execute({ companyId: "company-1", userId: "user-1", reportSettingId: "rs-1", sectionFieldMapping: {} })
    .then(() => null)
    .catch((caught: AppError) => caught)) as AppError;

  assert.equal(error.statusCode, 400);
  assert.ok(error.fields?.["sectionFieldMapping.salesTrend"]);
});

test("update - another company cannot update these settings", async () => {
  const repository = createRepository([existingSettings]);
  const useCase = new UpdateReportSettingsUseCase(repository);

  const error = (await useCase
    .execute({ companyId: "company-2", userId: "user-1", reportSettingId: "rs-1", isEnabled: false })
    .then(() => null)
    .catch((caught: AppError) => caught)) as AppError;

  assert.equal(error.statusCode, 404);
  assert.equal(repository.stored[0]?.isEnabled, true);
});

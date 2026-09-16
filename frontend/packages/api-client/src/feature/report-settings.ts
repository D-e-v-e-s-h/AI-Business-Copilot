import type { CreateReportSettingsRequest, ReportSettings, UpdateReportSettingsRequest } from "@copilot/types";

import type { ApiClient } from "../api-client";

/**
 * Feature API module for the Report Settings APIs - the three routes the backend
 * already exposes, and nothing more.
 *
 * Note the asymmetry, which is the backend's and not this module's: a settings
 * document is *read* by the `applicationId` it belongs to, because there is one
 * per application, but *updated* by its own `reportSettingId`.
 */

const BASE_PATH = "/api/report-settings";

export interface ReportSettingsApi {
  /**
   * 404 `NOT_FOUND` when the application has no settings yet. That is the
   * ordinary "not configured" state, not a failure - a caller renders a create
   * form rather than an error.
   */
  get(applicationId: string): Promise<ReportSettings>;
  /** 409 `CONFLICT` when settings already exist: one document per application. */
  create(body: CreateReportSettingsRequest): Promise<ReportSettings>;
  update(reportSettingId: string, body: UpdateReportSettingsRequest): Promise<ReportSettings>;
}

export const createReportSettingsApi = (client: ApiClient): ReportSettingsApi => ({
  get: async (applicationId) =>
    client.request<ReportSettings>(`${BASE_PATH}/${encodeURIComponent(applicationId)}`),

  create: async (body) => client.request<ReportSettings>(BASE_PATH, { method: "POST", body }),

  update: async (reportSettingId, body) =>
    client.request<ReportSettings>(`${BASE_PATH}/${encodeURIComponent(reportSettingId)}`, { method: "PATCH", body })
});

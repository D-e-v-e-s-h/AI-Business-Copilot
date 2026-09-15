import type {
  ApiPaginatedResponse,
  Application,
  ApplicationStatusResult,
  CreateApplicationRequest,
  GenerateToolsResult,
  ListApplicationsQuery,
  TestConnectionResult,
  UpdateApplicationRequest
} from "@copilot/types";

import type { ApiClient } from "../api-client";

/**
 * Feature API module for the Integration APIs — the "Feature API Module" step of
 * the canvas's SHARED API CLIENT FLOW, and the first one built.
 *
 * It covers the nine routes the backend already exposes and adds nothing: no
 * endpoint is invented here, and no call is composed that the backend does not
 * already serve. Its whole job is to name those routes once, in one place, so a
 * path or a query parameter is never spelled out inside a component.
 *
 * "Applications" is the dashboard's word for what the backend calls an
 * Integration. The route and the UI follow the canvas (`applications/`); the
 * paths below follow the backend (`/api/integrations`). The translation lives
 * here and nowhere else.
 */

const BASE_PATH = "/api/integrations";

export interface IntegrationsApi {
  list(query?: ListApplicationsQuery): Promise<ApiPaginatedResponse<Application>>;
  get(integrationId: string): Promise<Application>;
  create(body: CreateApplicationRequest): Promise<Application>;
  update(integrationId: string, body: UpdateApplicationRequest): Promise<Application>;
  activate(integrationId: string): Promise<Application>;
  deactivate(integrationId: string): Promise<Application>;
  getStatus(integrationId: string): Promise<ApplicationStatusResult>;
  testConnection(integrationId: string): Promise<TestConnectionResult>;
  generateTools(integrationId: string): Promise<GenerateToolsResult>;
}

/**
 * Takes the client rather than reaching for a module-level one: the client
 * carries the host's `tokenProvider`, and a shared package must never assume
 * which application is calling it or where its token comes from.
 */
export const createIntegrationsApi = (client: ApiClient): IntegrationsApi => ({
  /**
   * The one call that needs the whole envelope: the pager is rendered from
   * `pagination`, which unwrapping to `data` would discard.
   */
  list: async (query = {}) =>
    client.request<ApiPaginatedResponse<Application>>(BASE_PATH, {
      expect: "envelope",
      query: {
        page: query.page,
        limit: query.limit,
        // Undefined is dropped by the client, so "no filter" sends no parameter
        // at all rather than an empty one the backend would reject.
        status: query.status
      }
    }),

  get: async (integrationId) => client.request<Application>(`${BASE_PATH}/${encodeURIComponent(integrationId)}`),

  create: async (body) => client.request<Application>(BASE_PATH, { method: "POST", body }),

  update: async (integrationId, body) =>
    client.request<Application>(`${BASE_PATH}/${encodeURIComponent(integrationId)}`, { method: "PATCH", body }),

  activate: async (integrationId) =>
    client.request<Application>(`${BASE_PATH}/${encodeURIComponent(integrationId)}/activate`, { method: "PATCH" }),

  deactivate: async (integrationId) =>
    client.request<Application>(`${BASE_PATH}/${encodeURIComponent(integrationId)}/deactivate`, { method: "PATCH" }),

  getStatus: async (integrationId) =>
    client.request<ApplicationStatusResult>(`${BASE_PATH}/${encodeURIComponent(integrationId)}/status`),

  testConnection: async (integrationId) =>
    client.request<TestConnectionResult>(`${BASE_PATH}/${encodeURIComponent(integrationId)}/test-connection`, {
      method: "POST"
    }),

  /**
   * Downloads and validates the customer's Swagger document, then regenerates
   * the tool set — the slowest call in this module by a wide margin, and the
   * one most likely to meet the client's default timeout.
   */
  generateTools: async (integrationId) =>
    client.request<GenerateToolsResult>(`${BASE_PATH}/${encodeURIComponent(integrationId)}/generate-tools`, {
      method: "POST",
      timeoutMs: 120_000
    })
});

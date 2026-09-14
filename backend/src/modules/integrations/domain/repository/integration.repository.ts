import type { Integration, IntegrationStatus } from "../entities/integration.entity.js";

export type ListIntegrationsFilter = {
  page: number;
  limit: number;
  status?: IntegrationStatus;
};

export type ListIntegrationsResult = {
  items: Integration[];
  total: number;
};

export interface IntegrationRepository {
  create(integration: Integration): Promise<void>;
  update(integration: Integration): Promise<void>;
  findById(companyId: string, integrationId: string): Promise<Integration | null>;
  findByApplicationName(companyId: string, applicationName: string): Promise<Integration | null>;
  listByCompany(companyId: string, filter: ListIntegrationsFilter): Promise<ListIntegrationsResult>;
  /**
   * Every syncable integration (ACTIVE + FAILED) across every tenant, for the
   * Milestone 18 Swagger sync scheduler only.
   *
   * This is the one integration query that is not company-scoped, mirroring the
   * Milestone 16 precedent (`listEnabledAcrossCompanies`): a cron has no JWT and
   * therefore no companyId to scope by. It is internal by construction — no
   * controller, route, DTO or permission reaches it — every other method here
   * stays company-scoped, and each returned document keeps its own companyId so
   * the worker can re-read it tenant-scoped before doing anything.
   */
  listSyncableAcrossCompanies(): Promise<Integration[]>;

  /**
   * Milestone 42 — CORS. The second deliberate cross-tenant read, on the
   * Milestone 16 precedent and for the same reason: a CORS preflight is an
   * unauthenticated `OPTIONS` carrying no JWT, so there is no `companyId` to
   * scope by and the applicationId in the path is all there is.
   *
   * Returns only the origin list, never an Integration: the caller runs before
   * authentication, and handing it credentials, a Swagger URL or a status would
   * put tenant data one field access away from an unauthenticated code path.
   * `null` distinguishes "no such application" from "registers no origins".
   *
   * Internal-only. No controller, route, DTO or permission reaches it.
   */
  findAllowedOriginsByApplicationId(applicationId: string): Promise<string[] | null>;
}

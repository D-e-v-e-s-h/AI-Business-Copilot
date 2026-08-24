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
}

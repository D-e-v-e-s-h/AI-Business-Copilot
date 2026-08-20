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
}

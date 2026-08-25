import type { AiRole } from "../entities/ai-role.entity.js";

export type ListAiRolesFilter = {
  page: number;
  limit: number;
  isActive?: boolean;
};

export type ListAiRolesResult = {
  items: AiRole[];
  total: number;
};

/**
 * Every read and write is scoped by `companyId`, which always comes from the
 * verified JWT — an AI role belongs to exactly one company, and the scoping is
 * applied here rather than only in the use cases so no path can reach another
 * tenant's role (the Milestone 19/21 ownership precedent).
 */
export interface AiRoleRepository {
  /** Upsert — used for creation and for every update/activate/deactivate transition. */
  save(role: AiRole): Promise<void>;

  /** Null when it does not exist or belongs to another company. */
  findById(companyId: string, aiRoleId: string): Promise<AiRole | null>;

  /** Null when no role of this company carries that name. Backs the 409 on duplicates. */
  findByRoleName(companyId: string, roleName: string): Promise<AiRole | null>;

  /**
   * The company's currently *active* role for a main-application role string.
   *
   * Milestone 22 decision 6 allows only one, because Milestone 7's lookup takes
   * the first matching document (`.limit(1)`) — two active roles mapped to the
   * same main role would make the effective permission set depend on Firestore's
   * document ordering. Inactive roles are excluded here for the same reason they
   * are excluded there: they are invisible to enforcement.
   */
  findActiveByMappedMainRole(companyId: string, mappedMainRole: string): Promise<AiRole | null>;

  listByCompany(companyId: string, filter: ListAiRolesFilter): Promise<ListAiRolesResult>;
}

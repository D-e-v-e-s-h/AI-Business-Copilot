/**
 * The Access Control permission use cases need to resolve the role they are
 * addressing — to prove it exists, that it belongs to the caller's company, and
 * to learn its `mappedMainRole` so the permission cache can be invalidated for
 * the right key.
 *
 * They reach it through this structural port rather than by importing the
 * ai-roles module's use case directly, so the ownership/404 rule keeps its
 * single definition (`GetAiRoleUseCase`) while this module stays independent of
 * it — the Milestone 12 `ApplicationLookup` and Milestone 14 `IntegrationLookup`
 * precedent. Implementations throw a 404 `AppError` for a missing or
 * cross-company role; they never return null.
 */
export type LookedUpAiRole = {
  aiRoleId: string;
  companyId: string;
  mappedMainRole: string;
};

export interface AiRoleLookup {
  execute(companyId: string, aiRoleId: string): Promise<LookedUpAiRole>;
}

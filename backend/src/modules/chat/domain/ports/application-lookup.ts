/**
 * Confirms an applicationId is a real Integration owned by the requesting
 * company before the AI workflow ever runs against it — the "applicationId
 * must be validated and scoped correctly" requirement. Deliberately the same
 * shape as `GetIntegrationUseCase.execute`, which already throws 404
 * NOT_FOUND for a missing or cross-company applicationId (Milestone 8), so
 * the composition root wires that real use case straight through instead of
 * re-implementing tenant isolation.
 */
export interface ApplicationLookup {
  execute(companyId: string, applicationId: string): Promise<unknown>;
}

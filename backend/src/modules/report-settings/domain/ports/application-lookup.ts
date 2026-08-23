/**
 * Confirms an applicationId is a real Integration owned by the requesting
 * company before report settings are created against it. Deliberately the same
 * shape as `GetIntegrationUseCase.execute` (which already throws 404 NOT_FOUND
 * for a missing or cross-company applicationId), matching the Chat module's
 * ApplicationLookup precedent, so tenant isolation is not re-implemented here.
 */
export interface ApplicationLookup {
  execute(companyId: string, applicationId: string): Promise<unknown>;
}

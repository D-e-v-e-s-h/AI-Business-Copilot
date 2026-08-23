/**
 * Supplies the human-readable application name for the PDF header. Shaped like
 * `GetIntegrationUseCase.execute`, which is already company-scoped, so the
 * composition root wires that real use case through. Purely cosmetic: report
 * generation falls back to the applicationId if the lookup fails, since the
 * tenant check has already been done by the report settings lookup.
 */
export interface ApplicationNameLookupPort {
  execute(companyId: string, applicationId: string): Promise<{ applicationName: string }>;
}

/**
 * Narrow view of Milestone 15's `GenerateReportUseCase.execute`, used by the
 * worker so the job path reuses report generation whole — tool execution, API
 * authentication, the retry policy, normalization, charts, PDF rendering and
 * the analytics snapshot all stay exactly where M15 put them.
 *
 * Only `status` is surfaced: the worker decides whether the run produced a
 * report or was skipped, and never handles the PDF buffer or any business data
 * itself (delivery is future work).
 */
export interface ReportGeneratorPort {
  execute(input: {
    companyId: string;
    applicationId: string;
    date?: string;
  }): Promise<{ status: "GENERATED" | "SKIPPED" }>;
}

import { AppError } from "../../../shared/errors/app-error.js";
import { ERROR_CODES } from "../../../shared/errors/error-codes.js";
import type { ConnectionTester, ConnectionTestResult } from "../domain/repository/connection-tester.js";
import type { IntegrationRepository } from "../domain/repository/integration.repository.js";

export class TestConnectionUseCase {
  public constructor(
    private readonly integrationRepository: IntegrationRepository,
    private readonly connectionTester: ConnectionTester
  ) {}

  public async execute(companyId: string, integrationId: string): Promise<ConnectionTestResult> {
    const integration = await this.integrationRepository.findById(companyId, integrationId);

    if (!integration) {
      throw new AppError("Integration not found.", 404, ERROR_CODES.NOT_FOUND);
    }

    return this.connectionTester.test({
      baseApiUrl: integration.baseApiUrl,
      authenticationType: integration.authenticationType,
      credentials: integration.credentials
    });
  }
}

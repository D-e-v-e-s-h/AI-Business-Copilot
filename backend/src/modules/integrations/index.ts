import { env } from "../../config/env.js";
import { HttpConnectionTester } from "../../infrastructure/api-client/http-connection-tester.js";
import { AesGcmCredentialsCipher } from "../../infrastructure/crypto/credentials-cipher.js";
import { firestore } from "../../infrastructure/firestore/client.js";
import { FirestoreIntegrationRepository } from "../../infrastructure/firestore/repository/integration.repository.js";
import type { ConnectionTester } from "./domain/repository/connection-tester.js";
import type { IntegrationRepository } from "./domain/repository/integration.repository.js";
import { ActivateIntegrationUseCase } from "./usecase/activate-integration.usecase.js";
import { CreateIntegrationUseCase } from "./usecase/create-integration.usecase.js";
import { DeactivateIntegrationUseCase } from "./usecase/deactivate-integration.usecase.js";
import { GetIntegrationStatusUseCase } from "./usecase/get-integration-status.usecase.js";
import { GetIntegrationUseCase } from "./usecase/get-integration.usecase.js";
import { ListIntegrationsUseCase } from "./usecase/list-integrations.usecase.js";
import { TestConnectionUseCase } from "./usecase/test-connection.usecase.js";
import { UpdateIntegrationUseCase } from "./usecase/update-integration.usecase.js";

let integrationRepository: IntegrationRepository | undefined;
let connectionTester: ConnectionTester | undefined;

/**
 * Lazily-built composition root, deliberately not constructed at module import
 * time so controllers can defer importing this file until a request actually
 * needs it — keeping Firestore/encryption-key wiring out of code paths that
 * inject fakes (tests always pass their own use case instances).
 */
const getIntegrationRepository = (): IntegrationRepository => {
  if (!integrationRepository) {
    const encryptionKey = env.INTEGRATION_CREDENTIALS_ENCRYPTION_KEY;

    if (!encryptionKey) {
      throw new Error("INTEGRATION_CREDENTIALS_ENCRYPTION_KEY is required for the integrations module");
    }

    integrationRepository = new FirestoreIntegrationRepository(firestore, new AesGcmCredentialsCipher(encryptionKey));
  }

  return integrationRepository;
};

const getConnectionTester = (): ConnectionTester => {
  connectionTester ??= new HttpConnectionTester();

  return connectionTester;
};

export const getCreateIntegrationUseCase = (): CreateIntegrationUseCase =>
  new CreateIntegrationUseCase(getIntegrationRepository());

export const getListIntegrationsUseCase = (): ListIntegrationsUseCase =>
  new ListIntegrationsUseCase(getIntegrationRepository());

export const getGetIntegrationUseCase = (): GetIntegrationUseCase => new GetIntegrationUseCase(getIntegrationRepository());

export const getUpdateIntegrationUseCase = (): UpdateIntegrationUseCase =>
  new UpdateIntegrationUseCase(getIntegrationRepository());

export const getActivateIntegrationUseCase = (): ActivateIntegrationUseCase =>
  new ActivateIntegrationUseCase(getIntegrationRepository());

export const getDeactivateIntegrationUseCase = (): DeactivateIntegrationUseCase =>
  new DeactivateIntegrationUseCase(getIntegrationRepository());

export const getGetIntegrationStatusUseCase = (): GetIntegrationStatusUseCase =>
  new GetIntegrationStatusUseCase(getIntegrationRepository());

export const getTestConnectionUseCase = (): TestConnectionUseCase =>
  new TestConnectionUseCase(getIntegrationRepository(), getConnectionTester());

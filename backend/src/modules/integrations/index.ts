import { env } from "../../config/env.js";
import { HttpConnectionTester } from "../../infrastructure/api-client/http-connection-tester.js";
import { HttpSwaggerFetcher } from "../../infrastructure/api-client/http-swagger-fetcher.js";
import { AesGcmCredentialsCipher } from "../../infrastructure/crypto/credentials-cipher.js";
import { firestore } from "../../infrastructure/firestore/client.js";
import { FirestoreIntegrationRepository } from "../../infrastructure/firestore/repository/integration.repository.js";
import { getSwaggerSyncQueue } from "../../infrastructure/queue/client.js";
import { BullMqSwaggerSyncQueue } from "../../infrastructure/queue/swagger-sync-queue.js";
import { cacheRedis } from "../../infrastructure/redis/client.js";
import { RedisToolCacheRepository } from "../../infrastructure/redis/tool-cache.repository.js";
import { getActivityLogger } from "../activity-logs/index.js";
import { getToolVectorSearch } from "../ai/tools/vector-search.composition.js";
import { getNotifier, getSystemNotifier } from "../notifications/index.js";
import type { ConnectionTester } from "./domain/repository/connection-tester.js";
import type { IntegrationRepository } from "./domain/repository/integration.repository.js";
import type { SwaggerFetcher } from "./domain/repository/swagger-fetcher.js";
import type { ToolCacheRepository } from "./domain/repository/tool-cache.repository.js";
import { ActivateIntegrationUseCase } from "./usecase/activate-integration.usecase.js";
import { CreateIntegrationUseCase } from "./usecase/create-integration.usecase.js";
import { DeactivateIntegrationUseCase } from "./usecase/deactivate-integration.usecase.js";
import { GenerateToolsUseCase } from "./usecase/generate-tools.usecase.js";
import { GetIntegrationStatusUseCase } from "./usecase/get-integration-status.usecase.js";
import { GetIntegrationUseCase } from "./usecase/get-integration.usecase.js";
import { ListIntegrationsUseCase } from "./usecase/list-integrations.usecase.js";
import { ListSyncableIntegrationsUseCase } from "./usecase/list-syncable-integrations.usecase.js";
import { RunSwaggerSyncJobUseCase } from "./usecase/run-swagger-sync-job.usecase.js";
import { ScanIntegrationsForSyncUseCase } from "./usecase/scan-integrations-for-sync.usecase.js";
import { SwaggerSyncUseCase } from "./usecase/swagger-sync.usecase.js";
import { SwaggerToolPipeline } from "./usecase/swagger-tool-pipeline.js";
import { TestConnectionUseCase } from "./usecase/test-connection.usecase.js";
import { UpdateIntegrationUseCase } from "./usecase/update-integration.usecase.js";

let integrationRepository: IntegrationRepository | undefined;
let connectionTester: ConnectionTester | undefined;
let swaggerFetcher: SwaggerFetcher | undefined;
let toolCacheRepository: ToolCacheRepository | undefined;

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

const getSwaggerFetcher = (): SwaggerFetcher => {
  swaggerFetcher ??= new HttpSwaggerFetcher();

  return swaggerFetcher;
};

const getToolCacheRepository = (): ToolCacheRepository => {
  toolCacheRepository ??= new RedisToolCacheRepository(cacheRedis);

  return toolCacheRepository;
};

export const getCreateIntegrationUseCase = (): CreateIntegrationUseCase =>
  new CreateIntegrationUseCase(getIntegrationRepository(), getActivityLogger(), getNotifier());

export const getListIntegrationsUseCase = (): ListIntegrationsUseCase =>
  new ListIntegrationsUseCase(getIntegrationRepository());

export const getGetIntegrationUseCase = (): GetIntegrationUseCase => new GetIntegrationUseCase(getIntegrationRepository());

export const getUpdateIntegrationUseCase = (): UpdateIntegrationUseCase =>
  new UpdateIntegrationUseCase(getIntegrationRepository(), getActivityLogger());

export const getActivateIntegrationUseCase = (): ActivateIntegrationUseCase =>
  new ActivateIntegrationUseCase(getIntegrationRepository(), getActivityLogger());

export const getDeactivateIntegrationUseCase = (): DeactivateIntegrationUseCase =>
  new DeactivateIntegrationUseCase(getIntegrationRepository(), getActivityLogger());

export const getGetIntegrationStatusUseCase = (): GetIntegrationStatusUseCase =>
  new GetIntegrationStatusUseCase(getIntegrationRepository());

export const getTestConnectionUseCase = (): TestConnectionUseCase =>
  new TestConnectionUseCase(getIntegrationRepository(), getConnectionTester());

export const getGenerateToolsUseCase = (): GenerateToolsUseCase =>
  new GenerateToolsUseCase(
    getIntegrationRepository(),
    getSwaggerFetcher(),
    getToolCacheRepository(),
    getActivityLogger(),
    getNotifier(),
    getToolVectorSearch()
  );

/**
 * Milestone 18 — Swagger change detection.
 *
 * The scheduler reads across tenants through the internal
 * `ListSyncableIntegrationsUseCase` and hands work to BullMQ through the queue
 * port; the worker re-enters the tenant-scoped path and reuses the Milestone 9
 * generation pipeline whole. None of these has a controller, route or
 * permission — they are reachable only from `jobs/swagger-sync.job.ts`.
 */
const getSwaggerToolPipeline = (): SwaggerToolPipeline =>
  new SwaggerToolPipeline(getSwaggerFetcher(), getToolCacheRepository(), getToolVectorSearch());

export const getSwaggerSyncUseCase = (): SwaggerSyncUseCase =>
  new SwaggerSyncUseCase(
    getIntegrationRepository(),
    getSwaggerToolPipeline(),
    getActivityLogger(),
    getSystemNotifier()
  );

export const getScanIntegrationsForSyncUseCase = (): ScanIntegrationsForSyncUseCase =>
  new ScanIntegrationsForSyncUseCase(
    new ListSyncableIntegrationsUseCase(getIntegrationRepository()),
    new BullMqSwaggerSyncQueue(getSwaggerSyncQueue())
  );

export const getRunSwaggerSyncJobUseCase = (): RunSwaggerSyncJobUseCase =>
  new RunSwaggerSyncJobUseCase(getSwaggerSyncUseCase());

/**
 * Milestone 42 — CORS. Handed to `cors.middleware.ts` as a bare function rather
 * than a repository or a use case, because the caller runs before
 * authentication: the narrowest thing that answers the question is the only
 * thing it should be able to reach.
 *
 * Internal-only. No controller, route, DTO or permission reaches it.
 */
export const getFindAllowedOriginsForApplication = (): ((applicationId: string) => Promise<string[] | null>) => {
  const repository = getIntegrationRepository();

  return async (applicationId) => repository.findAllowedOriginsByApplicationId(applicationId);
};

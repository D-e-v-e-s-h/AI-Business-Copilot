import { AppError } from "../../../shared/errors/app-error.js";
import { ERROR_CODES } from "../../../shared/errors/error-codes.js";
import { parseSwaggerSyncJobPayload } from "../domain/entities/swagger-sync-job.entity.js";
import type { SwaggerSyncResult, SwaggerSyncUseCase } from "./swagger-sync.usecase.js";

/**
 * The Milestone 18 worker entry point: BullMQ Worker → SwaggerSyncUseCase.
 *
 * The worker runs without a request, without a JWT and without middleware, so
 * this use case re-establishes the guarantees a REST path would have given it:
 *
 *  - the payload is parsed and rejected unless it is exactly the two
 *    identifiers the scheduler writes;
 *  - the integration is re-read through the company-scoped repository inside
 *    `SwaggerSyncUseCase` (which raises 404 when the integration does not
 *    belong to the queued company), before any Swagger URL is fetched or any
 *    document is written.
 *
 * Failures are thrown rather than swallowed so BullMQ's bounded retry applies.
 * Re-running is safe: a sync is idempotent by construction — an unchanged hash
 * regenerates nothing, and a changed hash rebuilds the same deterministic tool
 * set from the same document.
 */
export class RunSwaggerSyncJobUseCase {
  public constructor(private readonly swaggerSync: Pick<SwaggerSyncUseCase, "execute">) {}

  public async execute(jobData: unknown): Promise<SwaggerSyncResult> {
    const payload = parseSwaggerSyncJobPayload(jobData);

    if (!payload) {
      throw new AppError("Swagger sync job payload is malformed.", 400, ERROR_CODES.VALIDATION_ERROR);
    }

    return this.swaggerSync.execute(payload.companyId, payload.integrationId);
  }
}

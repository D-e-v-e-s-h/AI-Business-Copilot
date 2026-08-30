import { logger } from "../../../config/logger.js";
import { AppError } from "../../../shared/errors/app-error.js";
import { ERROR_CODES } from "../../../shared/errors/error-codes.js";
import { SYSTEM_ACTOR_USER_ID } from "../../activity-logs/domain/entities/activity-log.entity.js";
import type { ActivityLogger } from "../../activity-logs/domain/ports/activity-logger.js";
import { INTEGRATION_NOTIFICATION_PERMISSION } from "../../notifications/domain/constants/system-notification-audience.js";
import type { SystemNotifier } from "../../notifications/domain/ports/system-notifier.js";
import { isSyncableIntegrationStatus, type Integration } from "../domain/entities/integration.entity.js";
import type { IntegrationRepository } from "../domain/repository/integration.repository.js";
import type { LoadedSwaggerDocument, SwaggerToolPipeline } from "./swagger-tool-pipeline.js";

export type SwaggerSyncStatus = "UNCHANGED" | "REGENERATED" | "RESTORED" | "SKIPPED";

export type SwaggerSyncResult = {
  status: SwaggerSyncStatus;
  companyId: string;
  integrationId: string;
  /** Tools in the generated set; null unless the status is REGENERATED or RESTORED. */
  toolCount: number | null;
};

/**
 * One integration's Swagger change detection —
 * Architecture_Design.excalidraw "Swagger Change Detection Flow Diagram":
 *
 *   Download Swagger/OpenAPI → Validate Swagger → Generate Swagger Hash
 *     → Compare with Stored Hash
 *         ├── Hash Same    → Tools present in Redis?
 *         │                    ├── Yes → Update lastSyncedAt → Stop
 *         │                    └── No  → Generate LangGraph Tools
 *         │                            → Store Tools (Redis)
 *         │                            → Update lastSyncedAt → Stop
 *         └── Hash Changed → Generate LangGraph Tools → Store Tools (Redis)
 *                          → Update Swagger Hash → Update lastSyncedAt
 *
 * The registry check on the Hash Same branch is Milestone 32, and is the
 * "Refresh Redis Tool Cache" row of the Excalidraw's background-job table.
 *
 * The document is downloaded exactly once: `SwaggerToolPipeline.load()` returns
 * both the parsed document and its hash, so the comparison happens after the
 * download and regeneration reuses the document already in hand.
 *
 * Frozen rule 12/13 live here: tools are regenerated only when the hash
 * actually differs or when the generated set has been lost from the cache
 * entirely — never merely because a sync ran or the server restarted. A
 * restart leaves `tools:<applicationId>` exactly where it was (the key carries
 * no TTL), so a restarted server still regenerates nothing.
 *
 * Milestone 25 closed the flow's two remaining deferred nodes. Both are on the
 * *Hash Changed* branch in the Excalidraw ("… → Update lastSyncedAt → Create
 * Activity Log → Create Notification → End"), and they are deliberately not the
 * same trigger:
 *
 *  - the **activity log** records the regeneration itself, attributed to
 *    `SYSTEM_ACTOR_USER_ID` because the cron has no JWT — the same actor
 *    Milestone 20 gave the scheduled report;
 *  - the **notification** is the trigger table's "Integration Failed" row, so it
 *    is emitted on the failure path rather than the success path, and only on
 *    the ACTIVE → FAILED transition (approved decision 9).
 *
 * The Hash Same branch announces nothing and logs nothing when the tool set is
 * still there, because nothing changed. A recovery writes one operational
 * warning and the same activity log a regeneration writes; it notifies nobody,
 * because no row of the frozen trigger table covers it.
 */
export class SwaggerSyncUseCase {
  public constructor(
    private readonly integrationRepository: IntegrationRepository,
    private readonly pipeline: SwaggerToolPipeline,
    private readonly activityLogger?: ActivityLogger,
    private readonly systemNotifier?: SystemNotifier
  ) {}

  public async execute(companyId: string, integrationId: string): Promise<SwaggerSyncResult> {
    // Tenant-scoped re-read: the worker runs without a request or a JWT, so
    // this is what re-establishes the isolation a REST path would have given
    // it. Another company's integration reads as absent.
    const integration = await this.integrationRepository.findById(companyId, integrationId);

    if (!integration) {
      throw new AppError("Integration not found.", 404, ERROR_CODES.NOT_FOUND);
    }

    // The integration may have been deactivated between the scan and this job
    // running. The owner's newer intent wins: nothing is fetched or written.
    if (!isSyncableIntegrationStatus(integration.status)) {
      return this.result("SKIPPED", integration, null);
    }

    const loaded = await this.loadOrMarkFailed(integration);

    // A null stored hash means this ACTIVE integration has never had tools
    // generated, so there is nothing to compare against and the correct
    // outcome is an initial synchronization, not a "no change" no-op.
    const unchanged = integration.swaggerHash !== null && integration.swaggerHash === loaded.swaggerHash;

    // Milestone 32 — the guard on the Hash Same branch, and the implementation
    // of the "Refresh Redis Tool Cache" background action.
    //
    // The hash answers "has the customer's Swagger changed?". Until this
    // milestone it was also being asked "do the tools still exist?", which it
    // cannot answer: the generated set lives only under `tools:<applicationId>`
    // in Redis, so an eviction, a flush or a Redis restarted without
    // persistence removed it while the hash in Firestore went on matching. The
    // sync then reported UNCHANGED on every six-hourly cycle for ever, the
    // integration stayed ACTIVE with a freshly advanced `lastSyncedAt`, and
    // chat quietly answered without the customer's data — no error, no log, no
    // notification, and no way back except a manual Generate Tools.
    //
    // Rebuilding is correct precisely because the tool set is *derived*: it is
    // a deterministic function of a document whose durable pointer
    // (`swaggerUrl`) and fingerprint (`swaggerHash`) are already in Firestore,
    // and toolIds are deterministic, so a restored set is byte-for-byte the set
    // that was lost. That is also why the tools themselves stay out of
    // Firestore: frozen rule 9 asks that Redis not be permanent business
    // storage, and the honest way to satisfy it is to make the cache genuinely
    // rebuildable rather than to keep a second copy of derived data.
    //
    // Consulted **only** when the hash matched — `&&` short-circuits, so a
    // changed Swagger regenerates on its own evidence and never pays for a
    // Redis round trip. `false` (the key is absent) is the only answer that
    // restores; `true` covers a legitimately empty set and `null` covers a
    // Redis that could not be reached. See `hasStoredTools`.
    const restoring = unchanged && (await this.pipeline.hasStoredTools(integration.integrationId)) === false;

    if (unchanged && !restoring) {
      // Hash Same → tools present (or Redis unreachable, which is not evidence
      // of loss) → update lastSyncedAt → stop. The tool set is deliberately
      // left exactly as it is. Status still moves to ACTIVE: reaching this
      // point means the fetch and validation succeeded, so an integration that
      // had been marked FAILED has demonstrably recovered.
      await this.persistSuccess(integration, integration.swaggerHash);

      return this.result("UNCHANGED", integration, null);
    }

    let toolCount: number;

    try {
      const tools = await this.pipeline.generateAndStore(loaded.document, integration.integrationId);
      toolCount = tools.length;
    } catch (error) {
      await this.markFailed(integration);

      throw error;
    }

    await this.persistSuccess(integration, loaded.swaggerHash);

    // The one signal a recovery produces. It is a warning rather than an info
    // line because the interesting fact is not that tools were generated but
    // that they had gone missing — an operator seeing this repeatedly is
    // looking at a Redis configured to evict or without persistence, which is
    // the deployment half of this milestone.
    //
    // Deliberately *not* a notification: no row of the frozen trigger table
    // covers a recovery, and inventing one would announce an infrastructure
    // event to tenant admins who can do nothing about it.
    //
    // Identifiers and a count only, per Milestone 28 — never the Swagger URL,
    // the tools or their endpoints.
    if (restoring) {
      logger.warn("Tool registry was missing and has been rebuilt from the unchanged Swagger document.", {
        companyId: integration.companyId,
        integrationId: integration.integrationId,
        toolCount
      });
    }

    // Excalidraw trigger table: "Tools Generated → Create activity log", reached
    // here through the scheduled sync's own "Create Activity Log" node — the
    // step Milestone 18 drew and Milestone 21 decision D8 left out of scope.
    //
    // Deliberately identical in shape to the one `GenerateToolsUseCase` writes
    // for the manual action, so the audit trail does not describe the same event
    // two different ways depending on who triggered it. The only difference is
    // the actor: the cron has no JWT, so it is the reserved SYSTEM value rather
    // than an invented or omitted userId (the Milestone 20 precedent).
    //
    // The tool *count* is recorded, never the tools themselves: their endpoints
    // describe the customer's API surface and do not belong in an audit
    // document.
    await this.activityLogger?.record({
      companyId: integration.companyId,
      userId: SYSTEM_ACTOR_USER_ID,
      action: "GENERATE",
      resource: "TOOL",
      resourceId: integration.integrationId,
      metadata: {
        applicationName: integration.applicationName,
        toolCount,
        status: "ACTIVE",
        trigger: "SWAGGER_SYNC"
      }
    });

    // RESTORED and REGENERATED are the same work reported honestly: one rebuilt
    // a lost cache from an unchanged document, the other followed a real
    // Swagger change. The audit log above is deliberately identical for both —
    // tools were generated by the scheduled sync either way, and inventing a
    // second `trigger` vocabulary for it would be an audit-schema change this
    // milestone has no reason to make.
    return this.result(restoring ? "RESTORED" : "REGENERATED", integration, toolCount);
  }

  private async loadOrMarkFailed(integration: Integration): Promise<LoadedSwaggerDocument> {
    try {
      return await this.pipeline.load(integration.swaggerUrl);
    } catch (error) {
      await this.markFailed(integration);

      throw error;
    }
  }

  /**
   * A failed sync marks the integration FAILED so the owner can see that its
   * tools are stale (`GET /api/integrations/:integrationId/status` already
   * exposes `status` and `lastSyncedAt`), and the scheduler retries it on the
   * next cycle because FAILED is a syncable status.
   *
   * `lastSyncedAt` is deliberately left untouched: it records the last
   * *successful* synchronization, so a failure must not make stale tools look
   * freshly checked.
   *
   * A failure to write the FAILED marker must not mask what actually went
   * wrong, so the original error is always the one that propagates — and the
   * job's bounded retries will attempt the whole sync again anyway.
   */
  private async markFailed(integration: Integration): Promise<void> {
    // Approved decision 9: the notification is a *transition*, not a state.
    // Captured before the write, because the write is what makes the transition
    // no longer observable.
    const isNewFailure = integration.status !== "FAILED";

    try {
      await this.integrationRepository.update({
        ...integration,
        status: "FAILED",
        updatedAt: new Date().toISOString()
      });
    } catch {
      // Intentionally swallowed — see above.
    }

    // Excalidraw trigger table: "Integration Failed → Notify the user that the
    // integration requires attention → Users with required integration
    // permission" — the row Milestone 21 decision D3 deferred for want of a
    // recipient.
    //
    // Only the ACTIVE → FAILED edge notifies. FAILED is a syncable status, so
    // the scheduler re-queues a broken integration on *every* 6-hour cycle and
    // BullMQ retries each of those jobs; without this guard one unreachable
    // Swagger URL would notify every admin of the company several times a day
    // for as long as it stayed broken, which is how a useful alert becomes noise
    // people mute. A recovery restores ACTIVE (`persistSuccess`), which re-arms
    // the transition, so the *next* genuine failure is announced again.
    //
    // Deliberately emitted even when the FAILED marker above could not be
    // written: the integration really did fail, and the owner needs to know that
    // more than the document needs to agree.
    //
    // The message carries the application's name only — never the Swagger URL,
    // the base URL, credentials or the underlying error text.
    if (isNewFailure) {
      await this.systemNotifier?.notifySystem({
        companyId: integration.companyId,
        permission: INTEGRATION_NOTIFICATION_PERMISSION,
        type: "FAILURE",
        message: `Synchronization failed for "${integration.applicationName}". The integration requires attention.`
      });
    }
  }

  /**
   * A successful sync — changed or unchanged — advances `lastSyncedAt` and
   * leaves the integration ACTIVE, which is also what restores an integration
   * that had previously been marked FAILED.
   */
  private async persistSuccess(integration: Integration, swaggerHash: string | null): Promise<void> {
    const now = new Date().toISOString();

    await this.integrationRepository.update({
      ...integration,
      swaggerHash,
      status: "ACTIVE",
      lastSyncedAt: now,
      updatedAt: now
    });
  }

  private result(status: SwaggerSyncStatus, integration: Integration, toolCount: number | null): SwaggerSyncResult {
    return {
      status,
      companyId: integration.companyId,
      integrationId: integration.integrationId,
      toolCount
    };
  }
}

import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

import { FirestoreActivityLogRepository } from "../src/infrastructure/firestore/repository/activity-log.repository.js";
import { FirestoreAiPermissionRepository } from "../src/infrastructure/firestore/repository/ai-permission.repository.js";
import { FirestoreAiRoleRepository } from "../src/infrastructure/firestore/repository/ai-role.repository.js";
import { FirestoreAnalyticsRepository } from "../src/infrastructure/firestore/repository/analytics.repository.js";
import { FirestoreConversationRepository } from "../src/infrastructure/firestore/repository/conversation.repository.js";
import { FirestoreIntegrationRepository } from "../src/infrastructure/firestore/repository/integration.repository.js";
import { FirestoreMessageRepository } from "../src/infrastructure/firestore/repository/message.repository.js";
import { FirestoreNotificationRecipientRepository } from "../src/infrastructure/firestore/repository/notification-recipient.repository.js";
import { FirestoreNotificationRepository } from "../src/infrastructure/firestore/repository/notification.repository.js";
import { FirestorePermissionRepository } from "../src/infrastructure/firestore/repository/permission.repository.js";
import { FirestoreReportRepository } from "../src/infrastructure/firestore/repository/report.repository.js";
import { FirestoreReportSettingsRepository } from "../src/infrastructure/firestore/repository/report-settings.repository.js";
import type { ActivityAction, ActivityResource } from "../src/modules/activity-logs/domain/entities/activity-log.entity.js";

/**
 * Milestone 23 — the deployment-side counterpart to the Milestone 17 route
 * audit, and the reason `firestore.indexes.json` cannot silently fall behind
 * the code.
 *
 * Firestore maintains single-field indexes automatically and can serve a query
 * whose filters are *all* equality by merging those single-field indexes. What
 * it cannot serve without a declared composite index is a query that combines
 * equality filters with a range filter on a **different** field: it raises
 * `FAILED_PRECONDITION` at runtime. Two shipped read paths have exactly that
 * shape — `FirestoreAnalyticsRepository.listByApplication` (Milestone 13) and
 * `FirestoreActivityLogRepository.listByCompany` (Milestone 20) — so until this
 * milestone, `GET /api/analytics/application/:applicationId?from=&to=` and
 * every date-filtered `GET /api/activity-logs` would have failed against real
 * Firestore while passing the whole test suite, because the in-memory fake
 * enforces no index requirements.
 *
 * These tests remove that blind spot by *observing the real repositories*
 * rather than by restating what their queries are believed to be: every
 * repository is driven through every query-issuing method and every reachable
 * filter combination against a recording client, and each captured query is
 * checked against the deployed index file. A future milestone that adds a range
 * filter, a new filter field, or a new query-issuing method fails here until it
 * declares the index that query needs.
 */

const backendRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const repositoryRoot = path.join(backendRoot, "src", "infrastructure", "firestore", "repository");

// --------------------------------------------------------------------------
// The deployed index file
// --------------------------------------------------------------------------

type IndexField = { fieldPath: string; order?: string; arrayConfig?: string };
type CompositeIndex = { collectionGroup: string; queryScope: string; fields: IndexField[] };
type IndexFile = { indexes: CompositeIndex[]; fieldOverrides: unknown[] };

const readJson = (file: string): unknown => JSON.parse(readFileSync(path.join(backendRoot, file), "utf8"));

const indexFile = readJson("firestore.indexes.json") as IndexFile;

/** A readable identity for an index, used in assertion messages. */
const describeIndex = (index: CompositeIndex): string =>
  `${index.collectionGroup}(${index.fields.map((field) => field.fieldPath).join(", ")})`;

// --------------------------------------------------------------------------
// A Firestore client that answers nothing and records every query shape
// --------------------------------------------------------------------------

type FirestoreOperator = "==" | ">=" | "<=";

/**
 * One query as Firestore would have to plan it: which fields carry equality
 * constraints, and which single field carries a range constraint. `>=` and
 * `<=` on the same field are one range, which is why this is a field name
 * rather than a list.
 */
type RecordedQuery = { collection: string; equality: string[]; range: string | null };

type RecordedFilter = { field: string; op: FirestoreOperator };

const toRecordedQuery = (collection: string, filters: readonly RecordedFilter[]): RecordedQuery => {
  const equality = filters.filter((filter) => filter.op === "==").map((filter) => filter.field);
  const ranges = [...new Set(filters.filter((filter) => filter.op !== "==").map((filter) => filter.field))];

  assert.ok(ranges.length <= 1, `${collection} issued a query with range filters on ${ranges.length} fields`);

  return { collection, equality, range: ranges[0] ?? null };
};

class RecordingQuery {
  public constructor(
    private readonly collectionName: string,
    private readonly recorded: RecordedQuery[],
    private readonly documents: ReadonlyArray<Record<string, unknown>>,
    private readonly filters: readonly RecordedFilter[] = []
  ) {}

  public where(field: string, op: FirestoreOperator, _value: unknown): RecordingQuery {
    return new RecordingQuery(this.collectionName, this.recorded, this.documents, [...this.filters, { field, op }]);
  }

  /** Milestone 7's `.limit(1)` narrows the result, never the index requirement. */
  public limit(_count: number): RecordingQuery {
    return this;
  }

  /**
   * A document-id read is not a query and needs no index, so it deliberately
   * records nothing — a fact one of the tests below asserts.
   */
  public doc(_id: string) {
    return {
      set: async (_data: Record<string, unknown>): Promise<void> => undefined,
      delete: async (): Promise<void> => undefined,
      get: async () => ({ exists: false, data: (): Record<string, unknown> | undefined => undefined })
    };
  }

  public async get() {
    this.recorded.push(toRecordedQuery(this.collectionName, this.filters));

    const docs = this.documents.map((data) => ({
      exists: true,
      data: () => ({ ...data }),
      get: (field: string) => data[field]
    }));

    return { empty: docs.length === 0, docs };
  }
}

class RecordingFirestore {
  public readonly queries: RecordedQuery[] = [];

  /**
   * Every query answers with these documents. The default is none, which keeps
   * the repositories out of their sorting and decryption paths — this client
   * exists to capture query *shapes*, not to behave like a store.
   */
  public constructor(private readonly documents: ReadonlyArray<Record<string, unknown>> = []) {}

  public collection(name: string): RecordingQuery {
    return new RecordingQuery(name, this.queries, this.documents);
  }
}

// --------------------------------------------------------------------------
// Driving every repository through every query it can issue
// --------------------------------------------------------------------------

const company = "cmp_001";
const owner = { companyId: company, userId: "usr_001" };
const page = { page: 1, limit: 20 };

/** Never invoked: no query in this file returns a document to decrypt. */
const unusedCipher = {
  encrypt: (): string => assert.fail("the recording client returns no integration documents"),
  decrypt: (): Record<string, string> => assert.fail("the recording client returns no integration documents")
};

const captureRepositoryQueries = async (): Promise<RecordedQuery[]> => {
  const firestore = new RecordingFirestore();

  const integrations = new FirestoreIntegrationRepository(firestore, unusedCipher);
  await integrations.findByApplicationName(company, "Shop API");
  await integrations.listByCompany(company, page);
  await integrations.listByCompany(company, { ...page, status: "ACTIVE" });
  await integrations.listSyncableAcrossCompanies();

  const analytics = new FirestoreAnalyticsRepository(firestore);
  await analytics.findByApplicationAndDate(company, "app_001", "2026-08-01");
  await analytics.listByCompany(company, page);

  // The frozen `?from=&to=&limit=` contract: both bounds are independent and
  // optional, so all four combinations are reachable from the REST API.
  for (const range of [{}, { from: "2026-08-01" }, { to: "2026-08-10" }, { from: "2026-08-01", to: "2026-08-10" }]) {
    await analytics.listByApplication(company, "app_001", { limit: 10, ...range });
  }

  // The frozen `?userId=&action=&resource=&from=&to=` contract: three optional
  // equality filters and an optional date range, all combinable, so every one
  // of the 8 x 4 combinations below is reachable from the REST API.
  const activityLogs = new FirestoreActivityLogRepository(firestore);

  for (const userId of [undefined, "usr_001"]) {
    for (const action of [undefined, "UPDATE" as ActivityAction]) {
      for (const resource of [undefined, "INTEGRATION" as ActivityResource]) {
        for (const range of [
          {},
          { from: "2026-08-01" },
          { to: "2026-08-10" },
          { from: "2026-08-01", to: "2026-08-10" }
        ]) {
          await activityLogs.listByCompany(company, { ...page, userId, action, resource, ...range });
        }
      }
    }
  }

  const conversations = new FirestoreConversationRepository(firestore);
  await conversations.listByOwner(owner, { ...page, applicationId: "app_001" });

  const messages = new FirestoreMessageRepository(firestore);
  await messages.listByConversation(owner, "conv_001", page);
  await messages.listRecentByConversation(owner, "conv_001", 20);

  const notifications = new FirestoreNotificationRepository(firestore);
  await notifications.listByOwner(owner, page);
  await notifications.listByOwner(owner, { ...page, isRead: true });
  await notifications.markAllRead(owner, "2026-08-26T00:00:00.000Z");
  await notifications.deleteAll(owner);

  // Milestone 25. Equality-only by construction (its structural client accepts
  // `"=="` and nothing else), so it needs no composite index — but it is driven
  // here anyway, because "needs no index" is a claim this file verifies rather
  // than one it takes on trust.
  const recipients = new FirestoreNotificationRecipientRepository(firestore);
  await recipients.listByCompany(company);

  const reportSettings = new FirestoreReportSettingsRepository(firestore);
  await reportSettings.findByApplication(company, "app_001");
  await reportSettings.listEnabledAcrossCompanies();

  // Milestone 27. The frozen `?page=&limit=&applicationId=&from=&to=` contract
  // reaches Firestore as equality filters only — `from`/`to`, the expiry
  // exclusion, the reportDate ordering and pagination are all applied in
  // memory. Both reachable query shapes are driven anyway, because "needs no
  // index" is a claim this file verifies rather than one it takes on trust.
  const reports = new FirestoreReportRepository(firestore);

  for (const applicationId of [undefined, "app_001"]) {
    for (const range of [
      {},
      { from: "2026-08-01" },
      { to: "2026-08-10" },
      { from: "2026-08-01", to: "2026-08-10" }
    ]) {
      await reports.listByCompany(company, { ...page, applicationId, ...range, now: new Date("2026-08-27T00:00:00Z") });
    }
  }

  const aiRoles = new FirestoreAiRoleRepository(firestore);
  await aiRoles.findByRoleName(company, "Operations Lead");
  await aiRoles.findActiveByMappedMainRole(company, "Manager");
  await aiRoles.listByCompany(company, page);
  await aiRoles.listByCompany(company, { ...page, isActive: true });

  const aiPermissions = new FirestoreAiPermissionRepository(firestore);
  await aiPermissions.findByRole(company, "role_001");

  // Milestone 7's enforcement repository issues its second query only when the
  // first one matched a role, so this one client answers with a role document.
  const enforcement = new RecordingFirestore([{ aiRoleId: "role_001", permissions: [] }]);
  await new FirestorePermissionRepository(enforcement).getPermissionsForRole(company, "Manager");

  return [...firestore.queries, ...enforcement.queries];
};

// --------------------------------------------------------------------------
// Index matching
// --------------------------------------------------------------------------

/**
 * Firestore serves an equality-plus-range query from an index whose leading
 * fields are exactly the equality-filtered ones (their order among themselves
 * does not matter) followed by the range field.
 */
const indexServes = (index: CompositeIndex, query: RecordedQuery): boolean => {
  if (index.collectionGroup !== query.collection || query.range === null) {
    return false;
  }

  const fields = index.fields.map((field) => field.fieldPath);

  if (fields.length !== query.equality.length + 1 || fields.at(-1) !== query.range) {
    return false;
  }

  const leading = new Set(fields.slice(0, -1));

  return leading.size === query.equality.length && query.equality.every((field) => leading.has(field));
};

/** Only an equality-plus-range query needs a declared composite index. */
const needsCompositeIndex = (query: RecordedQuery): boolean => query.range !== null && query.equality.length > 0;

// --------------------------------------------------------------------------
// Tests
// --------------------------------------------------------------------------

test("firebase.json deploys the index file this repository declares", () => {
  const firebaseConfig = readJson("firebase.json") as { firestore?: { indexes?: string } };

  assert.equal(
    firebaseConfig.firestore?.indexes,
    "firestore.indexes.json",
    "firebase.json must point at the index file the tests below verify, or a deploy would ship something else"
  );
});

test("the index file is well formed", () => {
  assert.ok(Array.isArray(indexFile.indexes));
  assert.ok(Array.isArray(indexFile.fieldOverrides));

  for (const index of indexFile.indexes) {
    assert.equal(index.queryScope, "COLLECTION", `${describeIndex(index)} must be collection-scoped`);
    assert.ok(index.fields.length >= 2, `${describeIndex(index)} has fewer than two fields, so Firestore indexes it automatically`);

    for (const field of index.fields) {
      assert.equal(field.order, "ASCENDING", `${describeIndex(index)} declares an unexpected order on ${field.fieldPath}`);
    }
  }

  const duplicates = indexFile.indexes.map(describeIndex);

  assert.equal(new Set(duplicates).size, duplicates.length, "the index file declares the same index twice");
});

test("every query the repositories issue that needs a composite index is declared", async () => {
  const queries = await captureRepositoryQueries();

  // A guard on the driver itself: if a repository stopped issuing queries — or
  // this file stopped driving it — the coverage assertion below would pass
  // vacuously.
  assert.ok(queries.length >= 50, `expected the repositories to issue at least 50 queries, captured ${queries.length}`);

  for (const query of queries) {
    if (!needsCompositeIndex(query)) {
      continue;
    }

    const covered = indexFile.indexes.some((index) => indexServes(index, query));

    assert.ok(
      covered,
      `no composite index covers ${query.collection}(${query.equality.join(", ")}) with a range on ${query.range}. ` +
        "Firestore raises FAILED_PRECONDITION for this query — add the index to firestore.indexes.json."
    );
  }
});

test("no declared index is unused by the shipped queries", async () => {
  const queries = await captureRepositoryQueries();

  for (const index of indexFile.indexes) {
    assert.ok(
      queries.some((query) => indexServes(index, query)),
      `${describeIndex(index)} is declared but no repository query needs it — a stale index costs storage and write latency on every document`
    );
  }
});

test("only the analytics and activity-log collections need composite indexes", async () => {
  const queries = await captureRepositoryQueries();
  const collections = [...new Set(queries.filter(needsCompositeIndex).map((query) => query.collection))].sort();

  // Stated explicitly rather than left implicit: every other repository's
  // narrow structural client interface accepts `"=="` only, so its queries are
  // all-equality and Firestore serves them by merging single-field indexes.
  assert.deepEqual(collections, ["activity_logs", "analytics"]);
  assert.deepEqual([...new Set(indexFile.indexes.map((index) => index.collectionGroup))].sort(), [
    "activity_logs",
    "analytics"
  ]);
});

test("the reports collection is served without any composite index", async () => {
  // Milestone 27's approved decision, asserted from the observed queries rather
  // than from the intent: every `reports` query is all-equality, so Firestore
  // serves it by merging single-field indexes. If a later change pushes the
  // date range or the expiry filter into Firestore, this fails first.
  const reportQueries = (await captureRepositoryQueries()).filter((query) => query.collection === "reports");

  assert.ok(reportQueries.length >= 8, `expected the reports repository to issue at least 8 queries, captured ${reportQueries.length}`);
  assert.ok(
    reportQueries.every((query) => query.range === null),
    "a reports query issued a range filter — the approved decision is equality-only, in-memory filtering"
  );
  assert.equal(indexFile.indexes.filter((index) => index.collectionGroup === "reports").length, 0);
});

test("the reports collection declares a Firestore TTL policy on expiresAt", () => {
  // Milestone 27. "Firestore report metadata uses expiresAt for TTL cleanup."
  // A TTL policy is a field override, not a composite index, so it adds nothing
  // to `indexes` — but it does have to be deployed, and `firebase.json` ships
  // this same file, so it belongs here where a drift would be caught.
  const overrides = indexFile.fieldOverrides as Array<{
    collectionGroup: string;
    fieldPath: string;
    ttl?: boolean;
    indexes?: unknown[];
  }>;

  const ttl = overrides.filter((override) => override.ttl === true);

  assert.equal(ttl.length, 1, "exactly one TTL policy is expected");
  assert.equal(ttl[0]?.collectionGroup, "reports");
  assert.equal(ttl[0]?.fieldPath, "expiresAt");
  // A TTL policy only deletes documents whose field is a Firestore Timestamp,
  // which is why `StoredReport.expiresAt` is a Date and not an ISO string.
  //
  // Single-field indexes are exempted deliberately: nothing queries `expiresAt`
  // (expiry is excluded in memory), so indexing it would cost a write on every
  // report for a lookup that never happens.
  assert.deepEqual(ttl[0]?.indexes, []);
});

test("the declared index set is exactly the nine the frozen query contracts require", () => {
  // analytics: companyId + applicationId + a date range (1).
  // activity_logs: companyId plus each subset of the three optional equality
  // filters, each combined with the createdAt range (2^3 = 8).
  assert.equal(indexFile.indexes.length, 9);
  assert.equal(indexFile.indexes.filter((index) => index.collectionGroup === "analytics").length, 1);
  assert.equal(indexFile.indexes.filter((index) => index.collectionGroup === "activity_logs").length, 8);
});

test("a document-id read is not a query and needs no index", async () => {
  const firestore = new RecordingFirestore();

  await new FirestoreActivityLogRepository(firestore).findById(company, "log_001");
  await new FirestoreAnalyticsRepository(firestore).findById(company, "analytics_001");
  await new FirestoreNotificationRepository(firestore).findById(owner, "ntf_001");
  await new FirestoreConversationRepository(firestore).findById(owner, "conv_001");
  // Milestone 25's `findByUser` is in this family rather than the query one: it
  // reads the document by its deterministic id, which is precisely why the
  // directory's per-user lookup costs no index.
  await new FirestoreNotificationRecipientRepository(firestore).findByUser(company, "usr_001");
  // Milestone 27: the same family — `reportId` *is* the lookup key, which is
  // why a per-report fetch costs no index either.
  await new FirestoreReportRepository(firestore).findById(company, "report:rs_001:2026-08-27");

  // This is why the `findById` family is absent from the coverage driver above,
  // and why no index in the file mentions a document id.
  assert.deepEqual(firestore.queries, []);
});

test("only the analytics and activity-log repositories can issue a range filter at all", () => {
  // The type-level guarantee behind the assertion above: each repository
  // declares its own structural Firestore query interface, and only these two
  // widen the operator beyond `"=="`. Widening another one is the change that
  // would introduce a new index requirement, so it must fail here until the
  // author extends the driver and the index file.
  const rangeCapable: string[] = [];

  for (const entry of readdirSync(repositoryRoot, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith(".repository.ts")) {
      continue;
    }

    const source = readFileSync(path.join(repositoryRoot, entry.name), "utf8");
    const declaration = source.match(/where\(field: string, op: ([^,]+),/);

    assert.ok(declaration, `${entry.name} declares no structural where() signature`);

    if (declaration[1].trim() !== '"=="') {
      rangeCapable.push(entry.name);
    }
  }

  assert.deepEqual(rangeCapable.sort(), ["activity-log.repository.ts", "analytics.repository.ts"]);
});

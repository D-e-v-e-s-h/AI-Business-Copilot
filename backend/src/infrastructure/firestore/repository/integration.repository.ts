import {
  SYNCABLE_INTEGRATION_STATUSES,
  type Integration
} from "../../../modules/integrations/domain/entities/integration.entity.js";
import type {
  IntegrationRepository,
  ListIntegrationsFilter,
  ListIntegrationsResult
} from "../../../modules/integrations/domain/repository/integration.repository.js";
import type { CredentialsCipher } from "../../crypto/credentials-cipher.js";

const INTEGRATIONS_COLLECTION = "integrations";

/**
 * Every integration created before Milestone 42 has no `allowedOrigins` field
 * at all. Reading that as `undefined` would put `undefined` into an
 * `Integration` typed `string[]`, so it is normalised to the closed value the
 * architecture defines — an empty array permits no browser origin. A stored
 * non-array is treated the same way rather than trusted.
 */
const toAllowedOrigins = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];

export interface IntegrationFirestoreDocumentSnapshot {
  exists: boolean;
  data(): Record<string, unknown> | undefined;
}

export interface IntegrationFirestoreQuerySnapshot {
  docs: ReadonlyArray<IntegrationFirestoreDocumentSnapshot>;
}

export interface IntegrationFirestoreDocumentRef {
  set(data: Record<string, unknown>): Promise<unknown>;
  get(): Promise<IntegrationFirestoreDocumentSnapshot>;
}

export interface IntegrationFirestoreAggregateQuery {
  get(): Promise<{ data(): { count: number } }>;
}

export interface IntegrationFirestoreQuery {
  where(field: string, op: "==", value: unknown): IntegrationFirestoreQuery;
  orderBy(field: string, direction: "asc" | "desc"): IntegrationFirestoreQuery;
  offset(count: number): IntegrationFirestoreQuery;
  limit(count: number): IntegrationFirestoreQuery;
  count(): IntegrationFirestoreAggregateQuery;
  get(): Promise<IntegrationFirestoreQuerySnapshot>;
}

export interface IntegrationFirestoreCollection extends IntegrationFirestoreQuery {
  doc(id: string): IntegrationFirestoreDocumentRef;
}

export interface IntegrationFirestoreClient {
  collection(name: string): IntegrationFirestoreCollection;
}

/**
 * Firestore-backed IntegrationRepository. Encrypts credentials before writing and
 * decrypts them after reading, so every other layer only ever sees plaintext
 * IntegrationCredentials. Pagination/sorting is done in memory, which is
 * appropriate for the expected (small) number of integrations per company.
 */
export class FirestoreIntegrationRepository implements IntegrationRepository {
  public constructor(
    private readonly firestoreClient: IntegrationFirestoreClient,
    private readonly cipher: CredentialsCipher
  ) {}

  public async create(integration: Integration): Promise<void> {
    await this.firestoreClient.collection(INTEGRATIONS_COLLECTION).doc(integration.integrationId).set(this.toDocument(integration));
  }

  public async update(integration: Integration): Promise<void> {
    await this.firestoreClient.collection(INTEGRATIONS_COLLECTION).doc(integration.integrationId).set(this.toDocument(integration));
  }

  public async findById(companyId: string, integrationId: string): Promise<Integration | null> {
    const snapshot = await this.firestoreClient.collection(INTEGRATIONS_COLLECTION).doc(integrationId).get();

    if (!snapshot.exists) {
      return null;
    }

    const data = snapshot.data();

    if (!data || data.companyId !== companyId) {
      return null;
    }

    return this.toEntity(data);
  }

  public async findByApplicationName(companyId: string, applicationName: string): Promise<Integration | null> {
    const snapshot = await this.firestoreClient
      .collection(INTEGRATIONS_COLLECTION)
      .where("companyId", "==", companyId)
      .where("applicationName", "==", applicationName)
      .get();

    const data = snapshot.docs[0]?.data();

    return data ? this.toEntity(data) : null;
  }

  public async listByCompany(companyId: string, filter: ListIntegrationsFilter): Promise<ListIntegrationsResult> {
    let query = this.firestoreClient.collection(INTEGRATIONS_COLLECTION).where("companyId", "==", companyId);

    if (filter.status) {
      query = query.where("status", "==", filter.status);
    }

    // Milestone 30. Newest first, ordered and paginated by Firestore.
    const total = (await query.count().get()).data().count;
    const snapshot = await query
      .orderBy("createdAt", "desc")
      .offset((filter.page - 1) * filter.limit)
      .limit(filter.limit)
      .get();

    const entities = snapshot.docs
      .map((doc) => doc.data())
      .filter((data): data is Record<string, unknown> => Boolean(data))
      .map((data) => this.toEntity(data));

    return { items: entities, total };
  }

  /**
   * The Milestone 18 scheduler's cross-tenant read (see the repository
   * interface for why it is not company-scoped).
   *
   * Issued as one equality query per syncable status rather than a single
   * `in` query, so the narrow structural client interface above stays at
   * `"=="` — the same shape every other integration query already needs. The
   * two statuses are disjoint, so the concatenation contains no duplicates.
   */
  public async listSyncableAcrossCompanies(): Promise<Integration[]> {
    const snapshots = await Promise.all(
      SYNCABLE_INTEGRATION_STATUSES.map(async (status) =>
        this.firestoreClient.collection(INTEGRATIONS_COLLECTION).where("status", "==", status).get()
      )
    );

    return snapshots.flatMap((snapshot) =>
      snapshot.docs
        .map((document) => document.data())
        .filter((data): data is Record<string, unknown> => Boolean(data))
        .map((data) => this.toEntity(data))
    );
  }

  /**
   * Milestone 42 — CORS. Cross-tenant by necessity: the caller is a preflight
   * with no JWT. Reads the one field it needs and returns nothing else.
   */
  public async findAllowedOriginsByApplicationId(applicationId: string): Promise<string[] | null> {
    const snapshot = await this.firestoreClient.collection(INTEGRATIONS_COLLECTION).doc(applicationId).get();

    if (!snapshot.exists) {
      return null;
    }

    const data = snapshot.data();

    return data ? toAllowedOrigins(data.allowedOrigins) : null;
  }

  private toDocument(integration: Integration): Record<string, unknown> {
    return {
      ...integration,
      credentials: integration.credentials ? this.cipher.encrypt(integration.credentials) : null
    };
  }

  private toEntity(data: Record<string, unknown>): Integration {
    const credentials = data.credentials;

    return {
      ...data,
      allowedOrigins: toAllowedOrigins(data.allowedOrigins),
      credentials: typeof credentials === "string" ? this.cipher.decrypt(credentials) : null
    } as Integration;
  }
}

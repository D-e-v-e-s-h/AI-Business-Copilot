import type { AiRole } from "../../../modules/ai-roles/domain/entities/ai-role.entity.js";
import type {
  AiRoleRepository,
  ListAiRolesFilter,
  ListAiRolesResult
} from "../../../modules/ai-roles/domain/repository/ai-role.repository.js";

/**
 * The same top-level collection Milestone 7's `FirestorePermissionRepository`
 * reads (Milestone 22 decision 3). The Excalidraw draws the two access-control
 * collections nested under an `access_control/` heading, but the enforcement
 * path has queried them as top-level collections since Milestone 7 and changing
 * the paths now would break authorization for every request.
 */
const AI_ROLES_COLLECTION = "ai_roles";

export interface AiRoleFirestoreDocumentSnapshot {
  exists: boolean;
  data(): Record<string, unknown> | undefined;
}

export interface AiRoleFirestoreQuerySnapshot {
  docs: ReadonlyArray<AiRoleFirestoreDocumentSnapshot>;
}

export interface AiRoleFirestoreDocumentRef {
  set(data: Record<string, unknown>): Promise<unknown>;
  get(): Promise<AiRoleFirestoreDocumentSnapshot>;
}

export interface AiRoleFirestoreQuery {
  where(field: string, op: "==", value: unknown): AiRoleFirestoreQuery;
  get(): Promise<AiRoleFirestoreQuerySnapshot>;
}

export interface AiRoleFirestoreCollection extends AiRoleFirestoreQuery {
  doc(id: string): AiRoleFirestoreDocumentRef;
}

export interface AiRoleFirestoreClient {
  collection(name: string): AiRoleFirestoreCollection;
}

/**
 * Firestore-backed `AiRoleRepository`, following the established narrow
 * structural client interface (only `"=="` is needed) with sorting and
 * pagination in memory — the `FirestoreActivityLogRepository` /
 * `FirestoreNotificationRepository` precedent, and appropriate here because a
 * company has a handful of custom roles, not thousands.
 *
 * Every document is written with exactly the frozen field set, so the documents
 * this repository creates are the documents Milestone 7's enforcement queries
 * (`companyId` + `mappedMainRole` + `isActive`) already know how to read.
 */
export class FirestoreAiRoleRepository implements AiRoleRepository {
  public constructor(private readonly firestoreClient: AiRoleFirestoreClient) {}

  public async save(role: AiRole): Promise<void> {
    await this.firestoreClient.collection(AI_ROLES_COLLECTION).doc(role.aiRoleId).set({ ...role });
  }

  public async findById(companyId: string, aiRoleId: string): Promise<AiRole | null> {
    const snapshot = await this.firestoreClient.collection(AI_ROLES_COLLECTION).doc(aiRoleId).get();

    if (!snapshot.exists) {
      return null;
    }

    const data = snapshot.data();

    // Another company's role reads as absent, so the use case's 404 is
    // indistinguishable from "does not exist".
    if (!data || data.companyId !== companyId) {
      return null;
    }

    return this.toEntity(data);
  }

  public async findByRoleName(companyId: string, roleName: string): Promise<AiRole | null> {
    const roles = await this.queryAll([
      ["companyId", companyId],
      ["roleName", roleName]
    ]);

    return roles[0] ?? null;
  }

  public async findActiveByMappedMainRole(companyId: string, mappedMainRole: string): Promise<AiRole | null> {
    const roles = await this.queryAll([
      ["companyId", companyId],
      ["mappedMainRole", mappedMainRole],
      ["isActive", true]
    ]);

    return roles[0] ?? null;
  }

  public async listByCompany(companyId: string, filter: ListAiRolesFilter): Promise<ListAiRolesResult> {
    const owned = await this.queryAll([["companyId", companyId]]);

    const matching = filter.isActive === undefined ? owned : owned.filter((role) => role.isActive === filter.isActive);

    // Newest first, with `aiRoleId` as a deterministic tie-breaker so pagination
    // cannot repeat or skip a document when two roles share a timestamp (the
    // Milestone 19/20/21 ordering rule).
    matching.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.aiRoleId.localeCompare(a.aiRoleId));

    const start = (filter.page - 1) * filter.limit;

    return { items: matching.slice(start, start + filter.limit), total: matching.length };
  }

  private async queryAll(filters: ReadonlyArray<[string, unknown]>): Promise<AiRole[]> {
    let query: AiRoleFirestoreQuery = this.firestoreClient.collection(AI_ROLES_COLLECTION);

    for (const [field, value] of filters) {
      query = query.where(field, "==", value);
    }

    const snapshot = await query.get();

    return snapshot.docs
      .map((doc) => doc.data())
      .filter((data): data is Record<string, unknown> => Boolean(data))
      .map((data) => this.toEntity(data));
  }

  private toEntity(data: Record<string, unknown>): AiRole {
    return data as unknown as AiRole;
  }
}

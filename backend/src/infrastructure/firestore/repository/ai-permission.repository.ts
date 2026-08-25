import type { AiPermission } from "../../../modules/ai-permissions/domain/entities/ai-permission.entity.js";
import type { AiPermissionRepository } from "../../../modules/ai-permissions/domain/repository/ai-permission.repository.js";

/** The same top-level collection Milestone 7's enforcement path reads (decision 3). */
const AI_PERMISSIONS_COLLECTION = "ai_permissions";

export interface AiPermissionFirestoreQuerySnapshot {
  docs: ReadonlyArray<{ data(): Record<string, unknown> | undefined }>;
}

export interface AiPermissionFirestoreDocumentRef {
  set(data: Record<string, unknown>): Promise<unknown>;
}

export interface AiPermissionFirestoreQuery {
  where(field: string, op: "==", value: unknown): AiPermissionFirestoreQuery;
  get(): Promise<AiPermissionFirestoreQuerySnapshot>;
}

export interface AiPermissionFirestoreCollection extends AiPermissionFirestoreQuery {
  doc(id: string): AiPermissionFirestoreDocumentRef;
}

export interface AiPermissionFirestoreClient {
  collection(name: string): AiPermissionFirestoreCollection;
}

/**
 * Firestore-backed `AiPermissionRepository` over the frozen `ai_permissions`
 * collection.
 *
 * `findByRole` is looked up by `companyId` + `roleId` rather than by document
 * id, because the caller only ever knows the role: decision 8 keeps at most one
 * document per role, and the document's own `permissionId` is never exposed by
 * the API. Both keys are always applied, so one company can never read or
 * overwrite another's permission document.
 *
 * The written field set is exactly the frozen one, and `isActive: true` is set
 * by the use case, so Milestone 7's enforcement query (`companyId` + `roleId` +
 * `isActive`) reads back what this repository writes.
 */
export class FirestoreAiPermissionRepository implements AiPermissionRepository {
  public constructor(private readonly firestoreClient: AiPermissionFirestoreClient) {}

  public async findByRole(companyId: string, roleId: string): Promise<AiPermission | null> {
    const snapshot = await this.firestoreClient
      .collection(AI_PERMISSIONS_COLLECTION)
      .where("companyId", "==", companyId)
      .where("roleId", "==", roleId)
      .get();

    const data = snapshot.docs[0]?.data();

    return data ? (data as unknown as AiPermission) : null;
  }

  public async save(permission: AiPermission): Promise<void> {
    await this.firestoreClient.collection(AI_PERMISSIONS_COLLECTION).doc(permission.permissionId).set({ ...permission });
  }
}

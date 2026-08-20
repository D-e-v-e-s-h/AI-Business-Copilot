import type { PermissionRepository } from "../../../modules/ai-permissions/domain/repository/permission.repository.js";
import {
  DEFAULT_PERMISSION_MATRIX,
  isDefaultRoleName
} from "../../../modules/ai-permissions/domain/constants/default-permission-matrix.js";

const AI_ROLES_COLLECTION = "ai_roles";
const AI_PERMISSIONS_COLLECTION = "ai_permissions";

export interface PermissionFirestoreSnapshot {
  empty: boolean;
  docs: ReadonlyArray<{ get(field: string): unknown }>;
}

export interface PermissionFirestoreQuery {
  where(field: string, op: "==", value: unknown): PermissionFirestoreQuery;
  limit(count: number): PermissionFirestoreQuery;
  get(): Promise<PermissionFirestoreSnapshot>;
}

export interface PermissionFirestoreClient {
  collection(name: string): PermissionFirestoreQuery;
}

/**
 * Reads AI role/permission documents from Firestore (the permanent source of truth).
 * Falls back to the frozen default permission matrix only when a default role name
 * has no matching document — custom roles must exist in Firestore.
 */
export class FirestorePermissionRepository implements PermissionRepository {
  public constructor(private readonly firestoreClient: PermissionFirestoreClient) {}

  public async getPermissionsForRole(companyId: string, role: string): Promise<readonly string[]> {
    const roleSnapshot = await this.firestoreClient
      .collection(AI_ROLES_COLLECTION)
      .where("companyId", "==", companyId)
      .where("mappedMainRole", "==", role)
      .where("isActive", "==", true)
      .limit(1)
      .get();

    if (roleSnapshot.empty) {
      return this.defaultPermissionsOrEmpty(role);
    }

    const aiRoleId = roleSnapshot.docs[0]?.get("aiRoleId");

    if (typeof aiRoleId !== "string" || aiRoleId.trim() === "") {
      return this.defaultPermissionsOrEmpty(role);
    }

    const permissionSnapshot = await this.firestoreClient
      .collection(AI_PERMISSIONS_COLLECTION)
      .where("companyId", "==", companyId)
      .where("roleId", "==", aiRoleId)
      .where("isActive", "==", true)
      .limit(1)
      .get();

    if (permissionSnapshot.empty) {
      return this.defaultPermissionsOrEmpty(role);
    }

    const permissions = permissionSnapshot.docs[0]?.get("permissions");

    return Array.isArray(permissions) ? (permissions as string[]) : this.defaultPermissionsOrEmpty(role);
  }

  private defaultPermissionsOrEmpty(role: string): readonly string[] {
    return isDefaultRoleName(role) ? DEFAULT_PERMISSION_MATRIX[role] : [];
  }
}

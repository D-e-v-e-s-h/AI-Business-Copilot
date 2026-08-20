export interface PermissionRepository {
  getPermissionsForRole(companyId: string, role: string): Promise<readonly string[]>;
}
